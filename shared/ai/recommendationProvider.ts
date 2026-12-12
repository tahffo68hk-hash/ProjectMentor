import { createLocalRecommendationResult } from "../recommendationFallback";
import type { RecommendationRequest, RecommendationResponse } from "../types";
import { isRecommendationResponse } from "../validators";
import { CancelledError, isCancelledError, requestJsonCompletion } from "./chatCompletion";
import type { ProviderDeps } from "./interviewProvider";

const recommendationInstruction = `
你是 ProjectMentor 的项目方向推荐助手。只做项目立项方向推荐，不生成商业计划书、PPT、市场报告或答辩材料。

推荐规则：
1. 必须依据 TeamProfile 推荐，不得生成与团队能力、资源和时间明显不匹配的项目。
2. 三个方向必须明显不同，不能只是名称不同。
3. 至少包含一个稳妥易落地、一个平衡创新性与可实现性、一个更具挑战性的方向。
4. 如果团队时间少、预算低或技术能力有限，应降低实现复杂度。
5. 如果缺少行业资源，不得假设用户拥有医院、企业、数据集等条件。
6. 不得虚构市场规模、论文数量、专利数量或获奖概率。
7. 不要承诺“国奖”“高获奖率”等结果。
8. 无法确认的信息写入 needsFurtherValidation。
9. 推荐项目必须能在学生团队能力范围内做出可演示 MVP。
10. 当前阶段只做项目立项方向。

只返回 JSON，不要返回 Markdown。必须返回：
{
  "recommendations": [
    {
      "id": "stable-id",
      "title": "项目暂定名称",
      "oneSentenceSummary": "一句话说明",
      "problem": "真实问题",
      "targetUsers": ["目标用户"],
      "whySuitable": ["为什么适合团队"],
      "teamAdvantages": ["团队已有优势"],
      "missingCapabilities": ["短板或需要补充的资源"],
      "requiredSkills": ["实现所需技能"],
      "coreFeatures": ["MVP 核心功能"],
      "estimatedDifficulty": "low",
      "estimatedDurationWeeks": 4,
      "estimatedBudget": "预算区间或说明",
      "innovationPotential": "创新潜力说明",
      "implementationRisk": ["落地风险"],
      "recommendedCompetitionTrack": ["适合赛道"],
      "nextSevenDaysPlan": [{"day": 1, "task": "第一天任务"}],
      "needsFurtherValidation": ["需要验证的事项"]
    }
  ],
  "profileSummary": "用于推荐的团队画像摘要",
  "warnings": ["重要提醒"]
}
`;

export async function runRecommendationProvider(
  request: RecommendationRequest,
  { config, fetchImpl, signal, onAttempt }: ProviderDeps,
): Promise<RecommendationResponse> {
  if (signal?.aborted) throw new CancelledError();

  if (config.mode === "mock") {
    return createLocalRecommendationResult(request.confirmedProfile);
  }

  try {
    const parsed = await requestJsonCompletion(
      config,
      {
        systemPrompt: recommendationInstruction,
        userContent: JSON.stringify({ confirmedProfile: request.confirmedProfile }),
        temperature: 0.35,
        maxTokens: 4096,
      },
      fetchImpl,
      { signal, onAttempt },
    );

    if (signal?.aborted) throw new CancelledError();
    return toLiveRecommendationResponse(parsed);
  } catch (error) {
    if (isCancelledError(error)) throw error;

    return {
      ...createLocalRecommendationResult(request.confirmedProfile),
      fallbackReason: error instanceof Error ? error.message : String(error),
    };
  }
}

function toLiveRecommendationResponse(parsed: unknown): RecommendationResponse {
  // The model must not be able to label its own output as a fallback (or vice versa).
  const candidate =
    parsed && typeof parsed === "object"
      ? { ...(parsed as Record<string, unknown>), source: "ai", fallbackReason: undefined }
      : parsed;

  if (!isRecommendationResponse(candidate)) {
    throw new Error("模型返回的推荐结果缺少必要字段，或不是 3 个方向。");
  }

  return {
    recommendations: candidate.recommendations,
    profileSummary: candidate.profileSummary,
    warnings: candidate.warnings,
    source: "ai",
  };
}
