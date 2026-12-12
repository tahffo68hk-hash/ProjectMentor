import type { LiveAttemptNotice } from "../types";

export function formatLiveAttempt(notice: LiveAttemptNotice): string {
  const step = `第 ${notice.attempt}/${notice.maxAttempts} 次`;

  if (notice.phase === "waiting") {
    return `${step}没有成功（${notice.reason ?? "请求失败"}），${notice.waitMs ?? 0}ms 后重试。`;
  }

  return `正在请求模型（${step}）。`;
}
