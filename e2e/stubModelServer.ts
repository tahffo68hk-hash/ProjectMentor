import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export type StubRequest = {
  path: string;
  authorization?: string;
  kind: "interview" | "recommendations";
  model: string;
};

export const STUB_INTERVIEW_REPLY = "（本地测试模型）收到。你们每周大概能投入多少小时？";
export const STUB_PROFILE_SUMMARY = "（本地测试模型）计算机专业团队，会 Python 和前端，关注教育。";

/**
 * - ok: valid answers.
 * - hang: reads the request and never responds.
 * - malformed: 200 with chat content that is not JSON.
 * - flaky: the first request gets HTTP 503, later ones are valid.
 */
export type StubScenario = "ok" | "hang" | "hang-recommendations" | "malformed" | "flaky";

// Speaks just enough of the OpenAI /chat/completions format for ProjectMentor.
export async function startStubModelServer(scenario: StubScenario = "ok"): Promise<{
  baseUrl: string;
  requests: StubRequest[];
  close(): Promise<void>;
}> {
  const requests: StubRequest[] = [];

  const server: Server = createServer(async (req, res) => {
    // A cancelled desktop request aborts the socket. The body can arrive empty
    // or cut off, and that must not surface as an unhandled exception.
    let body: { model: string; messages: Array<{ content: string }> };
    try {
      const raw = await readBody(req);
      if (!raw.trim()) return;
      body = JSON.parse(raw);
    } catch {
      if (!res.headersSent) res.writeHead(400).end();
      return;
    }

    const kind = body.messages[0].content.includes("项目方向推荐助手")
      ? "recommendations"
      : "interview";

    requests.push({
      path: req.url ?? "",
      authorization: req.headers.authorization,
      kind,
      model: body.model,
    });

    if (scenario === "hang" || (scenario === "hang-recommendations" && kind === "recommendations")) {
      return;
    }

    if (scenario === "flaky" && requests.length === 1) {
      res.writeHead(503).end("overloaded");
      return;
    }

    const content =
      scenario === "malformed"
        ? "Sure! Here is the JSON: {reply: 你好"
        : JSON.stringify(kind === "recommendations" ? recommendationPayload() : interviewPayload());
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }));
  });

  server.on("clientError", (_error, socket) => {
    socket.destroy();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function interviewPayload() {
  return {
    reply: STUB_INTERVIEW_REPLY,
    observations: ["团队偏工程能力"],
    pendingProfile: {
      membersAndMajors: ["3 名计算机专业学生"],
      skills: ["Python", "前端开发"],
      interests: ["教育科技"],
      competitions: ["挑战杯"],
      resources: ["有指导老师"],
      timeAndBudget: ["约三个月"],
      targetAwards: ["挑战杯金奖"],
    },
    missingFields: [],
    interviewComplete: true,
  };
}

function recommendationPayload() {
  const titles = ["课堂答疑整理助手", "编程作业反馈机器人", "自适应刷题路径规划"];
  const difficulties = ["low", "medium", "high"] as const;

  return {
    recommendations: titles.map((title, index) => ({
      id: `stub-${index}`,
      title,
      oneSentenceSummary: "由本地测试模型生成的示例方向。",
      problem: "学生课后问题分散，难以及时得到反馈。",
      targetUsers: ["本科生"],
      whySuitable: ["团队会 Python 与前端"],
      teamAdvantages: ["有导师指导"],
      missingCapabilities: ["用户调研经验"],
      requiredSkills: ["Python", "前端开发"],
      coreFeatures: ["问题收集", "自动归类"],
      estimatedDifficulty: difficulties[index],
      estimatedDurationWeeks: 4 + index * 2,
      estimatedBudget: "500 元以内",
      innovationPotential: "中等",
      implementationRisk: ["数据量不足"],
      recommendedCompetitionTrack: ["挑战杯"],
      nextSevenDaysPlan: [{ day: 1, task: "访谈 5 名同学" }],
      needsFurtherValidation: ["学生是否愿意使用"],
    })),
    profileSummary: STUB_PROFILE_SUMMARY,
    warnings: [],
  };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(data);
    };

    req.on("data", (chunk) => (data += chunk));
    req.on("end", finish);
    req.on("aborted", finish);
    req.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}
