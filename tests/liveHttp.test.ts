import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveAiConfig } from "../shared/ai/config";
import { runInterviewProvider } from "../shared/ai/interviewProvider";
import { runRecommendationProvider } from "../shared/ai/recommendationProvider";
import {
  interviewRequest,
  liveInterviewPayload,
  liveRecommendationPayload,
  sampleProfile,
} from "./helpers";

// A local stand-in for an OpenAI-compatible server, so the real fetch path is
// exercised without calling any paid API. The first path segment picks a scenario.
let server: Server;
let origin: string;
const received: Array<{ path: string; auth?: string }> = [];
const hits = new Map<string, number>();

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const body = JSON.parse(await readBody(req));
    const path = req.url ?? "";
    const scenario = path.split("/")[1];
    hits.set(scenario, (hits.get(scenario) ?? 0) + 1);
    received.push({ path, auth: req.headers.authorization });

    const system: string = body.messages[0].content;
    const content = system.includes("项目方向推荐助手")
      ? liveRecommendationPayload()
      : liveInterviewPayload;
    const completion = (text: string) =>
      JSON.stringify({ choices: [{ message: { content: text }, finish_reason: "stop" }] });

    if (scenario === "stall-body") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"choices":');
      return;
    }

    if (scenario === "flaky" && hits.get(scenario) === 1) {
      res.writeHead(503).end("overloaded");
      return;
    }

    if (scenario === "malformed") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(completion("Sure! Here is the JSON you asked for: {reply: 你好"));
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(completion(JSON.stringify(content)));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(
  () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
);

function liveDeps(scenario: string, extraEnv: Record<string, string> = {}) {
  return {
    config: resolveAiConfig({
      AI_MOCK_MODE: "false",
      AI_BASE_URL: `${origin}/${scenario}/v1`,
      AI_MODEL: "local-model",
      ...extraEnv,
    }),
    fetchImpl: fetch,
  };
}

describe("live mode against a local OpenAI-compatible server", () => {
  it("runs interview and recommendations end to end with the real fetch", async () => {
    const deps = liveDeps("ok");

    const interview = await runInterviewProvider(interviewRequest("你好"), deps);
    const recommendations = await runRecommendationProvider(
      { confirmedProfile: sampleProfile },
      deps,
    );

    expect(interview.source).toBe("ai");
    expect(interview.reply).toBe(liveInterviewPayload.reply);
    expect(recommendations.source).toBe("ai");
    expect(recommendations.recommendations).toHaveLength(3);
    expect(received.filter((r) => r.path.startsWith("/ok/")).map((r) => r.path)).toEqual([
      "/ok/v1/chat/completions",
      "/ok/v1/chat/completions",
    ]);
    expect(received.every((r) => r.auth === undefined)).toBe(true);
  });

  it("retries a 503 and then returns the model answer", async () => {
    const result = await runInterviewProvider(interviewRequest("你好"), liveDeps("flaky"));

    expect(result.source).toBe("ai");
    expect(hits.get("flaky")).toBe(2);
  });

  it("times out a server that sends headers and then stalls the body", async () => {
    const started = Date.now();
    const result = await runInterviewProvider(
      interviewRequest("你好"),
      liveDeps("stall-body", { AI_TIMEOUT_MS: "300", AI_MAX_RETRIES: "1" }),
    );

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toBe("模型接口在 300ms 内没有完成响应。（共尝试 2 次）");
    expect(hits.get("stall-body")).toBe(2);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it("does not retry malformed model output", async () => {
    const result = await runInterviewProvider(interviewRequest("你好"), liveDeps("malformed"));

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toBe("模型返回的内容不是合法 JSON。");
    expect(hits.get("malformed")).toBe(1);
  });

  it("falls back after one attempt when nothing is listening", async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise<void>((resolve) => closed.close(() => resolve()));

    const started = Date.now();
    const result = await runInterviewProvider(interviewRequest("你好"), {
      config: resolveAiConfig({
        AI_MOCK_MODE: "false",
        AI_BASE_URL: `http://127.0.0.1:${port}/v1`,
        AI_MODEL: "local-model",
      }),
      fetchImpl: fetch,
    });

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain("ECONNREFUSED");
    expect(result.fallbackReason).not.toContain("共尝试");
    expect(Date.now() - started).toBeLessThan(400);
  });
});

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}
