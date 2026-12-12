import type {
  AiStatus,
  CancellableChannel,
  InterviewApiRequest,
  InterviewApiResponse,
  LiveAttemptUpdate,
  RecommendationRequest,
  RecommendationResponse,
} from "./types";

export type DesktopIpcError = {
  code: "INVALID_REQUEST" | "INVALID_RESPONSE" | "INTERNAL_ERROR" | "CANCELLED";
  message: string;
};

export type DesktopIpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DesktopIpcError };

export type ProjectMentorDesktopApi = {
  getAppVersion(): Promise<string>;
  getAiStatus(): Promise<AiStatus>;
  interview(request: InterviewApiRequest): Promise<InterviewApiResponse>;
  getRecommendations(
    request: RecommendationRequest,
  ): Promise<RecommendationResponse>;
  cancelRequest(channel: CancellableChannel): void;
  onLiveAttempt(listener: (update: LiveAttemptUpdate) => void): () => void;
};
