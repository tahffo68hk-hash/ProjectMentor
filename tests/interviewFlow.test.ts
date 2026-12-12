import { describe, expect, it } from "vitest";
import {
  createLocalInterviewResult,
  pendingProfileToItems,
} from "../shared/interviewFallback";
import { createLocalRecommendationResult } from "../shared/recommendationFallback";
import { emptyTeamProfile, mergeConfirmedItems } from "../shared/teamProfile";
import { isRecommendationResponse } from "../shared/validators";

describe("local interview follow-up questions", () => {
  it("does not ask about sections it just extracted from the same message", () => {
    const result = createLocalInterviewResult("我们是计算机专业，会 Python", emptyTeamProfile);

    expect(result.pendingProfile).toMatchObject({
      membersAndMajors: ["计算机相关专业成员"],
      skills: ["Python"],
    });
    expect(result.missingFields).not.toContain("成员与专业");
    expect(result.missingFields).not.toContain("技能");
    expect(result.reply).toContain("兴趣方向、比赛信息");
    expect(result.reply).not.toContain("成员与专业");
  });

  it("still asks about sections that are neither confirmed nor pending", () => {
    const result = createLocalInterviewResult("你好", emptyTeamProfile);

    expect(result.pendingProfile).toEqual({});
    expect(result.missingFields).toHaveLength(7);
    expect(result.reply).toContain("成员与专业、技能");
    expect(result.interviewComplete).toBe(false);
  });

  it("marks the interview complete once confirmed plus pending items cover all but one section", () => {
    const result = createLocalInterviewResult(
      "计算机专业，会 Python，做教育，参加挑战杯，有导师，三个月",
      emptyTeamProfile,
    );

    expect(result.missingFields).toEqual(["目标奖项"]);
    expect(result.interviewComplete).toBe(true);
  });
});

describe("offline interview to recommendation flow", () => {
  it("extracts profile items, confirms them, and produces three distinct directions", () => {
    const first = createLocalInterviewResult(
      "我们三个人都是计算机专业，会 Python 和前端，对教育感兴趣，想参加挑战杯拿金奖，有导师，大概三个月。",
      emptyTeamProfile,
    );

    expect(first.source).toBe("fallback");
    expect(first.pendingProfile).toMatchObject({
      membersAndMajors: ["计算机相关专业成员"],
      skills: ["Python", "前端开发"],
      interests: ["教育科技"],
      competitions: ["挑战杯"],
      resources: ["导师指导"],
      timeAndBudget: ["时间：约三个月"],
      targetAwards: ["目标：金奖"],
    });

    const confirmed = mergeConfirmedItems(
      emptyTeamProfile,
      pendingProfileToItems(first.pendingProfile),
    );

    const repeat = createLocalInterviewResult("我们会 Python", confirmed);
    expect(repeat.pendingProfile).toEqual({});
    expect(repeat.interviewComplete).toBe(true);

    const recommendations = createLocalRecommendationResult(confirmed);
    expect(isRecommendationResponse(recommendations)).toBe(true);
    expect(recommendations.source).toBe("fallback");
    expect(new Set(recommendations.recommendations.map((item) => item.id)).size).toBe(3);
    expect(recommendations.recommendations.map((item) => item.estimatedDifficulty)).toEqual([
      "low",
      "medium",
      "high",
    ]);
  });
});
