import { isCancelledError } from "../shared/ai/chatCompletion";
import { runInterviewProvider, type ProviderDeps } from "../shared/ai/interviewProvider";
import { runRecommendationProvider } from "../shared/ai/recommendationProvider";
import type { DesktopIpcResult } from "../shared/ipc";
import type { InterviewApiResponse, RecommendationResponse } from "../shared/types";
import {
  isInterviewApiResponse,
  isRecommendationResponse,
  parseInterviewRequest,
  parseRecommendationRequest,
} from "../shared/validators";

export async function handleInterview(
  value: unknown,
  deps: ProviderDeps,
): Promise<DesktopIpcResult<InterviewApiResponse>> {
  const request = parseInterviewRequest(value);

  if (!request) {
    return failure("INVALID_REQUEST", "访谈请求格式不正确。");
  }

  try {
    const response = await runInterviewProvider(request, deps);

    if (deps.signal?.aborted) {
      return failure("CANCELLED", "已取消。");
    }

    return isInterviewApiResponse(response)
      ? success(response)
      : failure("INVALID_RESPONSE", "访谈结果格式不正确。");
  } catch (error) {
    if (isCancelledError(error)) {
      return failure("CANCELLED", "已取消。");
    }

    return failure("INTERNAL_ERROR", "访谈暂时无法处理，请稍后重试。");
  }
}

export async function handleRecommendations(
  value: unknown,
  deps: ProviderDeps,
): Promise<DesktopIpcResult<RecommendationResponse>> {
  const request = parseRecommendationRequest(value);

  if (!request) {
    return failure("INVALID_REQUEST", "推荐请求格式不正确。");
  }

  try {
    const response = await runRecommendationProvider(request, deps);

    if (deps.signal?.aborted) {
      return failure("CANCELLED", "已取消。");
    }

    return isRecommendationResponse(response)
      ? success(response)
      : failure("INVALID_RESPONSE", "推荐结果格式不正确。");
  } catch (error) {
    if (isCancelledError(error)) {
      return failure("CANCELLED", "已取消。");
    }

    return failure("INTERNAL_ERROR", "推荐暂时无法生成，请稍后重试。");
  }
}

export function isTrustedRendererUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);

    return (
      (url.protocol === "http:" && url.host === "localhost:3000") ||
      (url.protocol === "app:" && url.host === "projectmentor")
    );
  } catch {
    return false;
  }
}

export function success<T>(data: T): DesktopIpcResult<T> {
  return { ok: true, data };
}

export function failure<T>(
  code: "INVALID_REQUEST" | "INVALID_RESPONSE" | "INTERNAL_ERROR" | "CANCELLED",
  message: string,
): DesktopIpcResult<T> {
  return { ok: false, error: { code, message } };
}
