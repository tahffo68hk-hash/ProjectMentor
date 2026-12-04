import assert from "node:assert/strict";
import test from "node:test";
import { getRecommendationMissingFields } from "../shared/recommendationGate.ts";
import type { TeamProfile } from "../shared/types.ts";

function profile(partial: Partial<TeamProfile> = {}): TeamProfile {
  return {
    membersAndMajors: [],
    skills: [],
    interests: [],
    competitions: [],
    resources: [],
    timeAndBudget: [],
    targetAwards: [],
    ...partial,
  };
}

test("a recommendation needs members, skills, interests, a contest, and a resource", () => {
  assert.deepEqual(getRecommendationMissingFields(profile()), [
    "成员与专业",
    "技能",
    "兴趣方向",
    "比赛或目标奖项",
    "可用资源或时间预算",
  ]);
});

test("either a competition or a target award satisfies the contest requirement", () => {
  const ready = profile({
    membersAndMajors: ["计算机"],
    skills: ["前端开发"],
    interests: ["教育科技"],
    resources: ["导师指导"],
    targetAwards: ["省赛"],
  });

  assert.deepEqual(getRecommendationMissingFields(ready), []);
});

test("time and budget can stand in for resources", () => {
  const ready = profile({
    membersAndMajors: ["计算机"],
    skills: ["前端开发"],
    interests: ["教育科技"],
    competitions: ["校赛"],
    timeAndBudget: ["每周 10 小时"],
  });

  assert.deepEqual(getRecommendationMissingFields(ready), []);
});
