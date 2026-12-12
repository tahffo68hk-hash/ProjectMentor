import { vi } from "vitest";
import type { FetchLike } from "../shared/ai/chatCompletion";
import type { AiConfig } from "../shared/ai/config";
import { createLocalRecommendationResult } from "../shared/recommendationFallback";
import { emptyTeamProfile } from "../shared/teamProfile";
import type { InterviewApiRequest, TeamProfile } from "../shared/types";

export const liveConfig: Extract<AiConfig, { mode: "live" }> = {
  mode: "live",
  baseUrl: "http://model.test/v1",
  model: "test-model",
  apiKey: "sk-test-not-real",
  timeoutMs: 1_000,
  totalTimeoutMs: 5_000,
  maxRetries: 2,
  retryBaseDelayMs: 1,
  maxResponseBytes: 100_000,
};

export const mockConfig: AiConfig = { mode: "mock", reason: "test" };

export const sampleProfile: TeamProfile = {
  ...emptyTeamProfile,
  membersAndMajors: ["计算机相关专业成员"],
  skills: ["Python", "前端开发"],
  interests: ["教育科技"],
  competitions: ["挑战杯"],
  resources: ["导师指导"],
  timeAndBudget: ["时间：约三个月"],
  targetAwards: [],
};

export function interviewRequest(
  message: string,
  confirmedProfile: TeamProfile = emptyTeamProfile,
): InterviewApiRequest {
  return {
    message,
    messages: [{ role: "user", content: message }],
    confirmedProfile,
  };
}

export function completionResponse(
  content: unknown,
  status = 200,
  init: { headers?: Record<string, string>; finishReason?: string } = {},
): Response {
  const payload = {
    choices: [
      {
        message: {
          content: typeof content === "string" ? content : JSON.stringify(content),
        },
        finish_reason: init.finishReason ?? "stop",
      },
    ],
  };

  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
}

export function fetchReturning(content: unknown, status = 200) {
  return vi.fn<FetchLike>(async () => completionResponse(content, status));
}

/** Returns each queued response in order, repeating the last one. */
export function fetchSequence(...responses: Array<() => Response | Promise<Response>>) {
  let call = 0;
  return vi.fn<FetchLike>(async () => {
    const next = responses[Math.min(call, responses.length - 1)];
    call += 1;
    return next();
  });
}

export const liveInterviewPayload = {
  reply: "你们每周能投入多少时间？",
  observations: ["团队技术栈偏工程"],
  pendingProfile: { skills: [" Python ", "Python", ""], interests: ["教育科技"] },
  missingFields: ["时间与预算"],
  interviewComplete: false,
};

export function liveRecommendationPayload() {
  const { recommendations } = createLocalRecommendationResult(sampleProfile);

  return {
    recommendations: recommendations.map((item, index) => ({
      ...item,
      id: `live-${index}`,
      title: `模型方向 ${index + 1}`,
    })),
    profileSummary: "模型生成的画像摘要",
    warnings: [],
  };
}
