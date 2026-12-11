import { describe, expect, it } from "vitest";
import { resolveAiConfig, toAiStatus } from "../shared/ai/config";

const fullEnv = {
  AI_BASE_URL: "http://localhost:11434/v1/",
  AI_MODEL: "qwen2.5",
  AI_API_KEY: "sk-test-not-real",
};

describe("resolveAiConfig", () => {
  it("defaults to mock when nothing is set", () => {
    expect(resolveAiConfig({}).mode).toBe("mock");
  });

  it("stays in mock when credentials exist but AI_MOCK_MODE is not explicitly false", () => {
    expect(resolveAiConfig(fullEnv).mode).toBe("mock");
    expect(resolveAiConfig({ ...fullEnv, AI_MOCK_MODE: "true" }).mode).toBe("mock");
    expect(resolveAiConfig({ ...fullEnv, AI_MOCK_MODE: "0" }).mode).toBe("mock");
  });

  it("stays in mock and names the missing variables when live is requested without a model", () => {
    const config = resolveAiConfig({ AI_MOCK_MODE: "false", AI_BASE_URL: "http://x" });

    expect(config.mode).toBe("mock");
    expect(config.mode === "mock" && config.reason).toContain("AI_MODEL");
  });

  it("switches to live when AI_MOCK_MODE=false and endpoint plus model are set", () => {
    const config = resolveAiConfig({ ...fullEnv, AI_MOCK_MODE: "FALSE" });

    expect(config).toMatchObject({
      mode: "live",
      baseUrl: "http://localhost:11434/v1",
      model: "qwen2.5",
      apiKey: "sk-test-not-real",
      timeoutMs: 30_000,
    });
  });

  it("allows live mode without an API key for local OpenAI-compatible servers", () => {
    const config = resolveAiConfig({
      AI_MOCK_MODE: "false",
      AI_BASE_URL: "http://localhost:11434/v1",
      AI_MODEL: "qwen2.5",
      AI_TIMEOUT_MS: "5000",
    });

    expect(config).toMatchObject({ mode: "live", apiKey: undefined, timeoutMs: 5000 });
  });
});

describe("toAiStatus", () => {
  it("never exposes the API key to the renderer", () => {
    const status = toAiStatus(resolveAiConfig({ ...fullEnv, AI_MOCK_MODE: "false" }));

    expect(status).toEqual({
      mode: "live",
      model: "qwen2.5",
      baseUrl: "http://localhost:11434/v1",
    });
    expect(JSON.stringify(status)).not.toContain("sk-test-not-real");
  });
});
