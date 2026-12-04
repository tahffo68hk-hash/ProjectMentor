import type { TeamProfile } from "./types";

export function getRecommendationMissingFields(profile: TeamProfile): string[] {
  const missingFields: string[] = [];

  if (profile.membersAndMajors.length === 0) missingFields.push("成员与专业");
  if (profile.skills.length === 0) missingFields.push("技能");
  if (profile.interests.length === 0) missingFields.push("兴趣方向");
  if (profile.competitions.length === 0 && profile.targetAwards.length === 0) {
    missingFields.push("比赛或目标奖项");
  }
  if (profile.resources.length === 0 && profile.timeAndBudget.length === 0) {
    missingFields.push("可用资源或时间预算");
  }

  return missingFields;
}
