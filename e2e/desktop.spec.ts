import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  STUB_INTERVIEW_REPLY,
  STUB_PROFILE_SUMMARY,
  startStubModelServer,
} from "./stubModelServer";

const TEAM_MESSAGE =
  "我们三个人都是计算机专业，会Python和前端，对教育感兴趣，想参加挑战杯拿金奖，有导师，大概三个月。";

function packagedExecutable(): string {
  const root = path.resolve(__dirname, "..");
  const name = "projectmentor-desktop";
  const dir = path.join(root, "out", `${name}-${process.platform}-${process.arch}`);
  const executable =
    process.platform === "win32"
      ? path.join(dir, `${name}.exe`)
      : process.platform === "darwin"
        ? path.join(dir, `${name}.app`, "Contents", "MacOS", name)
        : path.join(dir, name);

  if (!fs.existsSync(executable)) {
    throw new Error(`Packaged app not found at ${executable}. Run \`npm run desktop:package\` first.`);
  }

  return executable;
}

async function launchApp(
  aiEnv: Record<string, string>,
  options: { envFile?: string } = {},
): Promise<{ app: ElectronApplication; page: Page }> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => !entry[0].startsWith("AI_") && entry[1] !== undefined,
    ),
  );
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "projectmentor-e2e-"));
  if (options.envFile !== undefined) {
    fs.writeFileSync(path.join(userDataDir, ".env"), options.envFile);
  }
  const videoDir = process.env.E2E_VIDEO_DIR;

  const app = await electron.launch({
    executablePath: packagedExecutable(),
    args: ["--no-sandbox", `--user-data-dir=${userDataDir}`],
    env: { ...env, ...aiEnv },
    ...(videoDir ? { recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } } } : {}),
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");

  return { app, page };
}

async function interviewUntilRecommendations(page: Page) {
  await page.getByRole("button", { name: "开始访谈" }).click();
  const input = page.getByPlaceholder("介绍团队成员、专业、技能、资源、预算或目标奖项...");
  await input.fill(TEAM_MESSAGE);
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.getByRole("button", { name: "确认写入" })).toBeVisible();
}

async function confirmAndOpenRecommendations(page: Page) {
  await page.getByRole("button", { name: "确认写入" }).click();
  await page.getByRole("link", { name: "查看项目推荐" }).click();
  await expect(page.getByRole("heading", { name: "项目方向推荐" })).toBeVisible();
}

function lastMentorReply(page: Page) {
  return page.locator("article").filter({ hasText: "创业导师" }).last();
}

test("mock mode is the default and every answer is labelled as local rules", async () => {
  const stub = await startStubModelServer();
  // Endpoint and model are set but AI_MOCK_MODE is not, so the app must stay offline.
  const { app, page } = await launchApp({ AI_BASE_URL: stub.baseUrl, AI_MODEL: "e2e-stub" });

  try {
    await interviewUntilRecommendations(page);

    await expect(page.getByText("演示模式：本地规则模拟，非模型输出")).toBeVisible();
    const reply = lastMentorReply(page);
    await expect(reply).toContainText("本地规则");
    await expect(reply).toContainText("我提取到了 8 条候选画像信息");
    await expect(reply).not.toContainText("成员与专业");
    await expect(page.getByText("模型生成")).toHaveCount(0);

    await confirmAndOpenRecommendations(page);
    await expect(page.getByText("来源：本地规则示例（非模型输出）")).toBeVisible();
    await expect(page.locator("article h2")).toHaveCount(3);

    expect(stub.requests).toEqual([]);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("live mode uses the configured endpoint and labels answers as model output", async () => {
  const stub = await startStubModelServer();
  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: stub.baseUrl,
    AI_MODEL: "e2e-stub",
  });

  try {
    await interviewUntilRecommendations(page);

    await expect(page.getByText("在线模型：e2e-stub")).toBeVisible();
    const reply = lastMentorReply(page);
    await expect(reply).toContainText("模型生成");
    await expect(reply).toContainText(STUB_INTERVIEW_REPLY);
    await expect(page.getByText("在线模型调用失败")).toHaveCount(0);

    await confirmAndOpenRecommendations(page);
    await expect(page.getByText("来源：在线模型生成")).toBeVisible();
    await expect(page.getByText(STUB_PROFILE_SUMMARY)).toBeVisible();
    await expect(page.getByRole("heading", { name: "编程作业反馈机器人" })).toBeVisible();

    expect(stub.requests.map((r) => [r.path, r.kind, r.model])).toEqual([
      ["/v1/chat/completions", "interview", "e2e-stub"],
      ["/v1/chat/completions", "recommendations", "e2e-stub"],
    ]);
    expect(stub.requests.every((r) => r.authorization === undefined)).toBe(true);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("live mode with the endpoint down falls back visibly instead of pretending", async () => {
  const stub = await startStubModelServer();
  const deadUrl = stub.baseUrl;
  await stub.close();

  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: deadUrl,
    AI_MODEL: "e2e-stub",
  });

  try {
    await interviewUntilRecommendations(page);

    await expect(page.getByText("在线模型：e2e-stub")).toBeVisible();
    const reply = lastMentorReply(page);
    await expect(reply).toContainText("本地规则");
    await expect(reply).not.toContainText("模型生成");
    await expect(page.getByText(/在线模型调用失败：无法连接模型接口/)).toBeVisible();
    await expect(page.getByRole("button", { name: "重试" })).toBeEnabled();

    await confirmAndOpenRecommendations(page);
    await expect(page.getByText("来源：本地规则示例（非模型输出）")).toBeVisible();
    await expect(page.getByText(/在线模型调用失败：无法连接模型接口/)).toBeVisible();
  } finally {
    await app.close();
  }
});

test("live mode retries a transient 503 and still labels the answer as model output", async () => {
  const stub = await startStubModelServer("flaky");
  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: stub.baseUrl,
    AI_MODEL: "e2e-stub",
  });

  try {
    await page.getByRole("button", { name: "开始访谈" }).click();
    await page.getByPlaceholder("介绍团队成员、专业、技能、资源、预算或目标奖项...").fill(TEAM_MESSAGE);
    await page.getByRole("button", { name: "发送" }).click();
    await expect(
      page.getByText("第 1/3 次没有成功（模型接口返回 HTTP 503。），500ms 后重试。"),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "确认写入" })).toBeVisible();

    const reply = lastMentorReply(page);
    await expect(reply).toContainText("模型生成");
    await expect(reply).toContainText(STUB_INTERVIEW_REPLY);
    await expect(page.getByText("在线模型调用失败")).toHaveCount(0);
    expect(stub.requests.map((r) => r.kind)).toEqual(["interview", "interview"]);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("live mode with a hung endpoint times out, retries once, and falls back visibly", async () => {
  const stub = await startStubModelServer("hang");
  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: stub.baseUrl,
    AI_MODEL: "e2e-stub",
    AI_TIMEOUT_MS: "800",
    AI_MAX_RETRIES: "1",
  });

  try {
    const started = Date.now();
    await interviewUntilRecommendations(page);
    const elapsed = Date.now() - started;

    const reply = lastMentorReply(page);
    await expect(reply).toContainText("本地规则");
    await expect(reply).not.toContainText("模型生成");
    await expect(
      page.getByText("在线模型调用失败：模型接口在 800ms 内没有完成响应。（共尝试 2 次）"),
    ).toBeVisible();
    expect(stub.requests.map((r) => r.kind)).toEqual(["interview", "interview"]);
    expect(elapsed).toBeLessThan(10_000);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("live mode with malformed model output falls back without retrying", async () => {
  const stub = await startStubModelServer("malformed");
  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: stub.baseUrl,
    AI_MODEL: "e2e-stub",
  });

  try {
    await interviewUntilRecommendations(page);

    const reply = lastMentorReply(page);
    await expect(reply).toContainText("本地规则");
    await expect(page.getByText("在线模型调用失败：模型返回的内容不是合法 JSON。")).toBeVisible();

    await confirmAndOpenRecommendations(page);
    await expect(page.getByText("来源：本地规则示例（非模型输出）")).toBeVisible();
    await expect(page.getByText("在线模型调用失败：模型返回的内容不是合法 JSON。")).toBeVisible();
    expect(stub.requests.map((r) => r.kind)).toEqual(["interview", "recommendations"]);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("packaged app reads live settings from <userData>/.env without exposing the key", async () => {
  const stub = await startStubModelServer();
  const key = "sk-e2e-dotenv-not-real";
  const { app, page } = await launchApp(
    {},
    {
      envFile: [
        "AI_MOCK_MODE=false",
        `AI_BASE_URL=${stub.baseUrl}`,
        "AI_MODEL=dotenv-stub",
        `AI_API_KEY=${key}`,
      ].join("\n"),
    },
  );

  try {
    await interviewUntilRecommendations(page);

    await expect(page.getByText("在线模型：dotenv-stub")).toBeVisible();
    await expect(lastMentorReply(page)).toContainText("模型生成");
    expect(stub.requests[0].authorization).toBe(`Bearer ${key}`);
    expect(await page.content()).not.toContain(key);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("cancelling a hung interview does not invent a local-rules reply", async () => {
  const stub = await startStubModelServer("hang");
  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: stub.baseUrl,
    AI_MODEL: "e2e-stub",
    AI_TIMEOUT_MS: "30000",
  });

  try {
    await page.getByRole("button", { name: "开始访谈" }).click();
    await page.getByPlaceholder("介绍团队成员、专业、技能、资源、预算或目标奖项...").fill(TEAM_MESSAGE);
    await page.getByRole("button", { name: "发送" }).click();
    await expect(page.getByText("正在请求模型（第 1/3 次）。")).toBeVisible();

    const started = Date.now();
    await page.getByRole("button", { name: "取消" }).click();

    await expect(
      page.getByText("已取消。这次没有生成回复，也没有用本地规则补一条。"),
    ).toBeVisible();
    expect(Date.now() - started).toBeLessThan(3_000);
    await expect(page.getByText("我提取到了")).toHaveCount(0);
    await expect(page.getByText("模型生成", { exact: true })).toHaveCount(0);
    await expect(page.getByText("本地规则", { exact: true })).toHaveCount(0);
    expect(stub.requests.map((r) => r.kind)).toEqual(["interview"]);
  } finally {
    await app.close();
    await stub.close();
  }
});

test("cancelling recommendations does not fall back to local examples", async () => {
  const stub = await startStubModelServer("hang-recommendations");
  const { app, page } = await launchApp({
    AI_MOCK_MODE: "false",
    AI_BASE_URL: stub.baseUrl,
    AI_MODEL: "e2e-stub",
    AI_TIMEOUT_MS: "30000",
  });

  try {
    await interviewUntilRecommendations(page);
    await confirmAndOpenRecommendations(page);
    await expect(page.getByText("正在请求模型（第 1/3 次）。")).toBeVisible();
    await page.getByRole("button", { name: "取消" }).click();

    await expect(
      page.getByText("已取消。没有生成新的推荐，也没有用本地规则补一份。"),
    ).toBeVisible();
    await expect(page.getByText("来源：")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "课堂答疑整理助手" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "课程项目拆解与进度助手" })).toHaveCount(0);
    expect(stub.requests.map((r) => r.kind)).toEqual(["interview", "recommendations"]);
  } finally {
    await app.close();
    await stub.close();
  }
});
