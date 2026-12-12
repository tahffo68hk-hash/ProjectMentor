import { createLocalInterviewResult } from "../interviewFallback";
import { teamProfileSections } from "../teamProfile";
import type { InterviewApiRequest, InterviewApiResponse, PendingProfile } from "../types";
import { isInterviewApiResponse } from "../validators";
import type { LiveAttemptNotice } from "../types";
import {
  CancelledError,
  isCancelledError,
  requestJsonCompletion,
  type FetchLike,
} from "./chatCompletion";
import type { AiConfig } from "./config";

export type ProviderDeps = {
  config: AiConfig;
  fetchImpl: FetchLike;
  signal?: AbortSignal;
  onAttempt?: (notice: LiveAttemptNotice) => void;
};

const interviewInstruction = `
你是 ProjectMentor 的 AI 创业导师，只做团队访谈，不生成项目推荐。

访谈规则：
1. 目标是在 5 到 8 轮对话中了解团队。
2. 每次最多追问两个相关问题。
3. 已确认的信息不得重复询问。
4. 不允许猜测用户没有提供的信息。
5. 信息模糊时应追问。
6. 每轮可以给出一句简短、有帮助的团队观察。
7. 提取的信息只能进入 pendingProfile，不能直接修改 confirmedProfile。
8. 如果没有提取到有效新信息，pendingProfile 应为空对象。
9. 信息足够后将 interviewComplete 设置为 true。
10. 当前阶段不生成项目推荐。

至少需要了解：
团队人数、成员专业、每位成员的技能、既往项目经验、兴趣领域、目标比赛、比赛截止时间、每周可投入时间、预算、导师/实验室/数据/设备/企业合作等资源、目标奖项、风险偏好。

只返回 JSON，不要返回 Markdown。格式如下：
{
  "reply": "AI 下一条访谈回复",
  "observations": ["对团队的简短观察"],
  "pendingProfile": {
    "membersAndMajors": [],
    "skills": [],
    "interests": [],
    "competitions": [],
    "resources": [],
    "timeAndBudget": [],
    "targetAwards": []
  },
  "missingFields": ["仍然缺失的重要信息"],
  "interviewComplete": false
}
`;

export async function runInterviewProvider(
  request: InterviewApiRequest,
  { config, fetchImpl, signal, onAttempt }: ProviderDeps,
): Promise<InterviewApiResponse> {
  if (signal?.aborted) throw new CancelledError();

  if (config.mode === "mock") {
    return createLocalInterviewResult(request.message, request.confirmedProfile);
  }

  try {
    const parsed = await requestJsonCompletion(
      config,
      {
        systemPrompt: interviewInstruction,
        userContent: JSON.stringify({
          message: request.message,
          recentMessages: request.messages.slice(-10),
          confirmedProfile: request.confirmedProfile,
        }),
        temperature: 0.2,
        maxTokens: 1024,
      },
      fetchImpl,
      { signal, onAttempt },
    );

    if (signal?.aborted) throw new CancelledError();
    return toLiveInterviewResponse(parsed);
  } catch (error) {
    if (isCancelledError(error)) throw error;

    return {
      ...createLocalInterviewResult(request.message, request.confirmedProfile),
      fallbackReason: error instanceof Error ? error.message : String(error),
    };
  }
}

function toLiveInterviewResponse(parsed: unknown): InterviewApiResponse {
  const candidate =
    parsed && typeof parsed === "object"
      ? { ...(parsed as Record<string, unknown>), source: "ai", fallbackReason: undefined }
      : parsed;

  if (!isInterviewApiResponse(candidate)) {
    throw new Error("模型返回的访谈结果缺少必要字段。");
  }

  return {
    reply: candidate.reply,
    observations: candidate.observations,
    pendingProfile: normalizePendingProfile(candidate.pendingProfile),
    missingFields: candidate.missingFields,
    interviewComplete: candidate.interviewComplete,
    source: "ai",
  };
}

function normalizePendingProfile(profile: PendingProfile): PendingProfile {
  const normalized: PendingProfile = {};

  teamProfileSections.forEach((section) => {
    const items = profile[section]
      ?.map((item) => item.trim())
      .filter((item) => item.length > 0) ?? [];

    if (items.length > 0) {
      normalized[section] = Array.from(new Set(items));
    }
  });

  return normalized;
}
