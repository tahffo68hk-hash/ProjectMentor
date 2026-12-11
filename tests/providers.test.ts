import { describe, expect, it, vi } from "vitest";
import type { FetchLike } from "../shared/ai/chatCompletion";
import { runInterviewProvider } from "../shared/ai/interviewProvider";
import { runRecommendationProvider } from "../shared/ai/recommendationProvider";
import { isInterviewApiResponse, isRecommendationResponse } from "../shared/validators";
import {
  fetchReturning,
  interviewRequest,
  liveConfig,
  liveInterviewPayload,
  liveRecommendationPayload,
  mockConfig,
  sampleProfile,
} from "./helpers";

describe("mock mode", () => {
  it("answers the interview locally without touching the network", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const result = await runInterviewProvider(
      interviewRequest("我们是计算机专业，会 Python"),
      { config: mockConfig, fetchImpl },
    );

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toBeUndefined();
    expect(isInterviewApiResponse(result)).toBe(true);
  });

  it("recommends locally without touching the network", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const result = await runRecommendationProvider(
      { confirmedProfile: sampleProfile },
      { config: mockConfig, fetchImpl },
    );

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.source).toBe("fallback");
    expect(isRecommendationResponse(result)).toBe(true);
  });
});

describe("live interview", () => {
  it("posts to the configured endpoint and labels the reply as model output", async () => {
    const fetchImpl = fetchReturning(liveInterviewPayload);
    const result = await runInterviewProvider(interviewRequest("你好"), {
      config: liveConfig,
      fetchImpl,
    });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("http://model.test/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer sk-test-not-real");
    expect(JSON.parse(init.body).model).toBe("test-model");

    expect(result).toEqual({
      reply: liveInterviewPayload.reply,
      observations: liveInterviewPayload.observations,
      pendingProfile: { skills: ["Python"], interests: ["教育科技"] },
      missingFields: ["时间与预算"],
      interviewComplete: false,
      source: "ai",
    });
  });

  it("omits the Authorization header when no key is configured", async () => {
    const fetchImpl = fetchReturning(liveInterviewPayload);
    await runInterviewProvider(interviewRequest("你好"), {
      config: { ...liveConfig, apiKey: undefined },
      fetchImpl,
    });

    expect(fetchImpl.mock.calls[0][1].headers).not.toHaveProperty("Authorization");
  });

  it("accepts JSON wrapped in a markdown code fence", async () => {
    const fetchImpl = fetchReturning("```json\n" + JSON.stringify(liveInterviewPayload) + "\n```");
    const result = await runInterviewProvider(interviewRequest("你好"), {
      config: liveConfig,
      fetchImpl,
    });

    expect(result.source).toBe("ai");
  });

  it.each([
    ["an HTTP error", fetchReturning(liveInterviewPayload, 500), "HTTP 500"],
    ["non-JSON content", fetchReturning("not json"), "不是合法 JSON"],
    ["a missing field", fetchReturning({ reply: "hi" }), "缺少必要字段"],
    [
      "an unknown profile section",
      fetchReturning({ ...liveInterviewPayload, pendingProfile: { hobbies: ["x"] } }),
      "缺少必要字段",
    ],
    [
      "a network failure",
      vi.fn<FetchLike>(async () => {
        throw new Error("ECONNREFUSED");
      }),
      "ECONNREFUSED",
    ],
  ])("falls back to local rules and says why on %s", async (_label, fetchImpl, reason) => {
    const result = await runInterviewProvider(interviewRequest("我们会 Python"), {
      config: liveConfig,
      fetchImpl,
    });

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain(reason);
    expect(result.pendingProfile.skills).toEqual(["Python"]);
    expect(isInterviewApiResponse(result)).toBe(true);
  });

  it("falls back when the model does not answer before the timeout", async () => {
    const fetchImpl = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const result = await runInterviewProvider(interviewRequest("你好"), {
      config: { ...liveConfig, timeoutMs: 20 },
      fetchImpl,
    });

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain("20ms");
  });

  it("does not leak the API key into the fallback reason", async () => {
    const result = await runInterviewProvider(interviewRequest("你好"), {
      config: liveConfig,
      fetchImpl: fetchReturning({}, 401),
    });

    expect(result.fallbackReason).not.toContain(liveConfig.apiKey);
  });
});

describe("live recommendations", () => {
  it("returns three model directions labelled as model output", async () => {
    const fetchImpl = fetchReturning({ ...liveRecommendationPayload(), source: "fallback" });
    const result = await runRecommendationProvider(
      { confirmedProfile: sampleProfile },
      { config: liveConfig, fetchImpl },
    );

    expect(result.source).toBe("ai");
    expect(result.fallbackReason).toBeUndefined();
    expect(result.recommendations.map((item) => item.id)).toEqual(["live-0", "live-1", "live-2"]);
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).messages[1].content).toContain("挑战杯");
  });

  it("falls back when the model returns fewer than three directions", async () => {
    const payload = liveRecommendationPayload();
    payload.recommendations = payload.recommendations.slice(0, 2);

    const result = await runRecommendationProvider(
      { confirmedProfile: sampleProfile },
      { config: liveConfig, fetchImpl: fetchReturning(payload) },
    );

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain("3 个方向");
    expect(isRecommendationResponse(result)).toBe(true);
  });
});
