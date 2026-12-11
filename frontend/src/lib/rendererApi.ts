import { createLocalInterviewResult } from "@/lib/interviewFallback";
import { createLocalRecommendationResult } from "@/lib/recommendationFallback";
import type {
  AiStatus,
  InterviewApiRequest,
  InterviewApiResponse,
  RecommendationRequest,
  RecommendationResponse,
} from "@/types/chat";

const browserPreviewStatus: AiStatus = {
  mode: "mock",
  reason: "浏览器预览没有连接 Electron 主进程，使用本地规则模拟。",
};

export async function getAiStatus(): Promise<AiStatus> {
  if (typeof window !== "undefined" && window.projectMentor) {
    return window.projectMentor.getAiStatus();
  }

  return browserPreviewStatus;
}

export async function interview(
  request: InterviewApiRequest,
): Promise<InterviewApiResponse> {
  if (typeof window !== "undefined" && window.projectMentor) {
    return window.projectMentor.interview(request);
  }

  return createLocalInterviewResult(request.message, request.confirmedProfile);
}

export async function getRecommendations(
  request: RecommendationRequest,
): Promise<RecommendationResponse> {
  if (typeof window !== "undefined" && window.projectMentor) {
    return window.projectMentor.getRecommendations(request);
  }

  return createLocalRecommendationResult(request.confirmedProfile);
}
