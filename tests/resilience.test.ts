import { describe, expect, it, vi } from "vitest";
import type { FetchLike } from "../shared/ai/chatCompletion";
import { resolveAiConfig, toAiStatus, type LiveAiConfig } from "../shared/ai/config";
import { runInterviewProvider } from "../shared/ai/interviewProvider";
import { formatLiveAttempt } from "../shared/ai/attemptNotice";
import type { LiveAttemptNotice } from "../shared/types";
import { runRecommendationProvider } from "../shared/ai/recommendationProvider";
import {
  completionResponse,
  fetchReturning,
  fetchSequence,
  interviewRequest,
  liveConfig,
  liveInterviewPayload,
  sampleProfile,
} from "./helpers";

const ok = () => completionResponse(liveInterviewPayload);
const status = (code: number, headers?: Record<string, string>) => () =>
  new Response("error", { status: code, headers });

async function interviewWith(fetchImpl: FetchLike, config: Partial<LiveAiConfig> = {}) {
  return runInterviewProvider(interviewRequest("我们会 Python"), {
    config: { ...liveConfig, ...config },
    fetchImpl,
  });
}

function networkFailure(code: string) {
  return () => {
    throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
  };
}

function neverResolvingFetch(): FetchLike {
  return (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
}

describe("retry on transient failures", () => {
  it.each([500, 502, 503, 429])("retries HTTP %i and returns the model answer", async (code) => {
    const fetchImpl = fetchSequence(status(code), ok);
    const result = await interviewWith(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.source).toBe("ai");
    expect(result.fallbackReason).toBeUndefined();
  });

  it("retries a reset connection", async () => {
    const fetchImpl = fetchSequence(networkFailure("ECONNRESET"), ok);
    expect((await interviewWith(fetchImpl)).source).toBe("ai");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries a timeout", async () => {
    let call = 0;
    const fetchImpl = vi.fn<FetchLike>((url, init) =>
      call++ === 0 ? neverResolvingFetch()(url, init) : Promise.resolve(ok()),
    );
    const result = await interviewWith(fetchImpl, { timeoutMs: 30 });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.source).toBe("ai");
  });

  it("gives up after maxRetries and labels the answer as a fallback with the attempt count", async () => {
    const fetchImpl = fetchSequence(status(503));
    const result = await interviewWith(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toBe("模型接口返回 HTTP 503。（共尝试 3 次）");
  });

  it("honours Retry-After when it fits in the time budget", async () => {
    const fetchImpl = fetchSequence(status(429, { "Retry-After": "0" }), ok);
    expect((await interviewWith(fetchImpl)).source).toBe("ai");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not wait for a Retry-After longer than the remaining budget", async () => {
    const fetchImpl = fetchSequence(status(429, { "Retry-After": "120" }), ok);
    const started = Date.now();
    const result = await interviewWith(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain("HTTP 429");
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("never exceeds the total time budget even when every attempt hangs", async () => {
    const fetchImpl = vi.fn<FetchLike>(neverResolvingFetch());
    const started = Date.now();
    const result = await interviewWith(fetchImpl, {
      timeoutMs: 100,
      totalTimeoutMs: 250,
      retryBaseDelayMs: 10,
      maxRetries: 5,
    });
    const elapsed = Date.now() - started;

    expect(result.source).toBe("fallback");
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(3);
    expect(elapsed).toBeLessThan(500);
  });
});

describe("no retry on permanent failures", () => {
  it.each([
    ["HTTP 400", status(400), "HTTP 400"],
    ["HTTP 401", status(401), "HTTP 401"],
    ["HTTP 404", status(404), "HTTP 404"],
    ["connection refused", networkFailure("ECONNREFUSED"), "ECONNREFUSED"],
    ["unknown host", networkFailure("ENOTFOUND"), "ENOTFOUND"],
    ["non-JSON model content", () => completionResponse("这不是 JSON"), "不是合法 JSON"],
    ["non-JSON response body", () => new Response("<html>", { status: 200 }), "不是合法 JSON 响应"],
    ["schema-invalid model JSON", () => completionResponse({ reply: 1 }), "缺少必要字段"],
    ["empty content", () => completionResponse("  "), "空内容"],
    [
      "output truncated at max_tokens",
      () => completionResponse('{"reply": "半截', 200, { finishReason: "length" }),
      "max_tokens",
    ],
  ])("%s: one attempt, then a labelled fallback", async (_label, response, reason) => {
    const fetchImpl = fetchSequence(response, ok);
    const result = await interviewWith(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain(reason);
    expect(result.fallbackReason).not.toContain("共尝试");
  });
});

describe("timeouts and size caps", () => {
  it("times out when headers arrive but the body never finishes", async () => {
    const stalledBody = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"choices":'));
          },
        }),
        { status: 200 },
      );
    const fetchImpl = fetchSequence(stalledBody);
    const started = Date.now();
    const result = await interviewWith(fetchImpl, { timeoutMs: 50, maxRetries: 1 });

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toBe("模型接口在 50ms 内没有完成响应。（共尝试 2 次）");
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("rejects a response whose Content-Length exceeds the cap without reading it", async () => {
    const fetchImpl = fetchSequence(
      () => new Response("x", { status: 200, headers: { "Content-Length": "5000000" } }),
    );
    const result = await interviewWith(fetchImpl);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.fallbackReason).toContain("超过 100000 字节上限");
  });

  it("stops reading a streamed body once it passes the cap", async () => {
    let pulled = 0;
    const endless = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            pulled += 1;
            controller.enqueue(new Uint8Array(16_384));
          },
        }),
        { status: 200 },
      );
    const result = await interviewWith(fetchSequence(endless));

    expect(result.source).toBe("fallback");
    expect(result.fallbackReason).toContain("字节上限");
    expect(pulled).toBeLessThan(20);
  });
});

describe("token cap", () => {
  it("sends per-request max_tokens defaults", async () => {
    const interviewFetch = fetchReturning(liveInterviewPayload);
    await interviewWith(interviewFetch);
    const recommendationFetch = fetchReturning({});
    await runRecommendationProvider(
      { confirmedProfile: sampleProfile },
      { config: liveConfig, fetchImpl: recommendationFetch },
    );

    expect(JSON.parse(interviewFetch.mock.calls[0][1].body).max_tokens).toBe(1024);
    expect(JSON.parse(recommendationFetch.mock.calls[0][1].body).max_tokens).toBe(4096);
  });

  it("uses AI_MAX_TOKENS when configured", async () => {
    const fetchImpl = fetchReturning(liveInterviewPayload);
    await interviewWith(fetchImpl, { maxTokens: 256 });

    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).max_tokens).toBe(256);
  });
});

describe("attempt notices and cancel", () => {
  it("tells the caller about each attempt and the wait between them", async () => {
    const notices: LiveAttemptNotice[] = [];
    const result = await runInterviewProvider(interviewRequest("我们会 Python"), {
      config: liveConfig,
      fetchImpl: fetchSequence(status(503), ok),
      onAttempt: (notice) => notices.push(notice),
    });

    expect(result.source).toBe("ai");
    expect(notices).toEqual([
      { attempt: 1, maxAttempts: 3, phase: "request" },
      {
        attempt: 1,
        maxAttempts: 3,
        phase: "waiting",
        waitMs: liveConfig.retryBaseDelayMs,
        reason: "模型接口返回 HTTP 503。",
      },
      { attempt: 2, maxAttempts: 3, phase: "request" },
    ]);
    expect(formatLiveAttempt(notices[1])).toBe(
      "第 1/3 次没有成功（模型接口返回 HTTP 503。），1ms 后重试。",
    );
    expect(formatLiveAttempt(notices[0])).toBe("正在请求模型（第 1/3 次）。");
  });

  it("stops during the backoff when cancelled and does not fall back or retry", async () => {
    const fetchImpl = fetchSequence(status(503), ok);
    const controller = new AbortController();
    const started = Date.now();

    // The total budget has to cover the backoff, or the client gives up
    // immediately and never reaches the waiting phase.
    await expect(
      runInterviewProvider(interviewRequest("我们会 Python"), {
        config: { ...liveConfig, retryBaseDelayMs: 5_000, totalTimeoutMs: 30_000 },
        fetchImpl,
        signal: controller.signal,
        onAttempt: (notice) => {
          if (notice.phase === "waiting") controller.abort();
        },
      }),
    ).rejects.toMatchObject({ name: "CancelledError", message: "已取消。" });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("aborts the current request when cancelled and does not substitute a local reply", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          controller.abort();
        }),
    );

    await expect(
      runInterviewProvider(interviewRequest("我们会 Python"), {
        config: liveConfig,
        fetchImpl,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: "CancelledError" });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("resilience config", () => {
  const base = { AI_MOCK_MODE: "false", AI_BASE_URL: "http://x/v1", AI_MODEL: "m" };

  it("uses bounded defaults", () => {
    expect(resolveAiConfig(base)).toMatchObject({
      timeoutMs: 30_000,
      totalTimeoutMs: 60_000,
      maxRetries: 2,
      maxResponseBytes: 1_000_000,
      maxTokens: undefined,
    });
  });

  it("parses overrides, caps retries, and ignores junk", () => {
    expect(
      resolveAiConfig({
        ...base,
        AI_MAX_RETRIES: "99",
        AI_TIMEOUT_MS: "5000",
        AI_TOTAL_TIMEOUT_MS: "1000",
        AI_MAX_RESPONSE_BYTES: "2048",
        AI_MAX_TOKENS: "512",
      }),
    ).toMatchObject({
      maxRetries: 5,
      timeoutMs: 5000,
      totalTimeoutMs: 5000,
      maxResponseBytes: 2048,
      maxTokens: 512,
    });
    expect(resolveAiConfig({ ...base, AI_MAX_RETRIES: "0" })).toMatchObject({ maxRetries: 0 });
    expect(resolveAiConfig({ ...base, AI_MAX_RETRIES: "two", AI_TIMEOUT_MS: "-1" })).toMatchObject({
      maxRetries: 2,
      timeoutMs: 30_000,
    });
  });

  it("strips credentials embedded in the base URL before sending status to the renderer", () => {
    const status = toAiStatus(
      resolveAiConfig({ ...base, AI_BASE_URL: "https://user:secret@example.com/v1/" }),
    );

    expect(status).toMatchObject({ baseUrl: "https://example.com/v1" });
    expect(JSON.stringify(status)).not.toContain("secret");
  });
});
