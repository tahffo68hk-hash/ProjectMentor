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
// exercised without calling any paid API.
let server: Server;
let baseUrl: string;
const received: Array<{ path: string; auth?: string; body: { messages: Array<{ content: string }> } }> = [];

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const body = JSON.parse(await readBody(req));
    received.push({ path: req.url ?? "", auth: req.headers.authorization, body });

    const system: string = body.messages[0].content;
    const content = system.includes("项目方向推荐助手")
      ? liveRecommendationPayload()
      : liveInterviewPayload;

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }));
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("live mode against a local OpenAI-compatible server", () => {
  it("runs interview and recommendations end to end with the real fetch", async () => {
    const config = resolveAiConfig({
      AI_MOCK_MODE: "false",
      AI_BASE_URL: baseUrl,
      AI_MODEL: "local-model",
    });
    const deps = { config, fetchImpl: fetch };

    const interview = await runInterviewProvider(interviewRequest("你好"), deps);
    const recommendations = await runRecommendationProvider(
      { confirmedProfile: sampleProfile },
      deps,
    );

    expect(interview.source).toBe("ai");
    expect(interview.reply).toBe(liveInterviewPayload.reply);
    expect(recommendations.source).toBe("ai");
    expect(recommendations.recommendations).toHaveLength(3);
    expect(received.map((r) => r.path)).toEqual(["/v1/chat/completions", "/v1/chat/completions"]);
    expect(received.every((r) => r.auth === undefined)).toBe(true);
  });

  it("falls back with a reason when the server is unreachable", async () => {
    const config = resolveAiConfig({
      AI_MOCK_MODE: "false",
      AI_BASE_URL: "http://127.0.0.1:1/v1",
      AI_MODEL: "local-model",
    });

    const result = await runInterviewProvider(interviewRequest("你好"), {
      config,
      fetchImpl: fetch,
    });

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain("无法连接模型接口");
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
