import { describe, expect, it, vi } from "vitest";
import {
  handleInterview,
  handleRecommendations,
  isTrustedRendererUrl,
} from "../electron/handlers";
import type { FetchLike } from "../shared/ai/chatCompletion";
import {
  fetchReturning,
  interviewRequest,
  liveConfig,
  liveRecommendationPayload,
  mockConfig,
  sampleProfile,
} from "./helpers";

describe("desktop IPC handlers", () => {
  it.each([
    ["null", null],
    ["an empty message", interviewRequest("   ")],
    ["a malformed profile", { ...interviewRequest("hi"), confirmedProfile: { skills: "x" } }],
  ])("rejects %s before any provider runs", async (_label, value) => {
    const fetchImpl = vi.fn<FetchLike>();
    const result = await handleInterview(value, { config: liveConfig, fetchImpl });

    expect(result).toEqual({
      ok: false,
      error: { code: "INVALID_REQUEST", message: "访谈请求格式不正确。" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns a local interview result in mock mode", async () => {
    const result = await handleInterview(interviewRequest("我们想参加挑战杯"), {
      config: mockConfig,
      fetchImpl: vi.fn<FetchLike>(),
    });

    expect(result.ok && result.data.source).toBe("fallback");
    expect(result.ok && result.data.pendingProfile.competitions).toEqual(["挑战杯"]);
  });

  it("returns model recommendations in live mode", async () => {
    const result = await handleRecommendations(
      { confirmedProfile: sampleProfile },
      { config: liveConfig, fetchImpl: fetchReturning(liveRecommendationPayload()) },
    );

    expect(result.ok && result.data.source).toBe("ai");
  });

  it("cancels before any model call and does not return a local interview", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn<FetchLike>();

    const result = await handleInterview(interviewRequest("我们会 Python"), {
      config: liveConfig,
      fetchImpl,
      signal: controller.signal,
    });

    expect(result).toEqual({
      ok: false,
      error: { code: "CANCELLED", message: "已取消。" },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain("Python");
  });

  it("rejects a recommendation request without a profile", async () => {
    const result = await handleRecommendations({}, {
      config: mockConfig,
      fetchImpl: vi.fn<FetchLike>(),
    });

    expect(result.ok).toBe(false);
  });
});

describe("isTrustedRendererUrl", () => {
  it.each([
    ["http://localhost:3000/chat/", true],
    ["app://projectmentor/recommendations/", true],
    ["http://localhost:3001/", false],
    ["https://example.com/", false],
    ["file:///etc/passwd", false],
    ["", false],
  ])("%s -> %s", (url, expected) => {
    expect(isTrustedRendererUrl(url)).toBe(expected);
  });
});
