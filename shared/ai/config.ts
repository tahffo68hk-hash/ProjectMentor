import type { AiStatus } from "../types";

export type AiEnv = Record<string, string | undefined>;

export type AiConfig =
  | { mode: "mock"; reason: string }
  | {
      mode: "live";
      baseUrl: string;
      model: string;
      apiKey?: string;
      timeoutMs: number;
    };

const DEFAULT_TIMEOUT_MS = 30_000;

// Live mode is opt-in: AI_MOCK_MODE must be exactly "false". Anything else,
// including an unset variable, keeps the app on the local rule-based mock.
export function resolveAiConfig(env: AiEnv): AiConfig {
  const mockMode = env.AI_MOCK_MODE?.trim().toLowerCase();

  if (mockMode !== "false") {
    return {
      mode: "mock",
      reason: "AI_MOCK_MODE 未设置为 false，使用本地规则模拟。",
    };
  }

  const baseUrl = env.AI_BASE_URL?.trim();
  const model = env.AI_MODEL?.trim();
  const missing = [
    baseUrl ? null : "AI_BASE_URL",
    model ? null : "AI_MODEL",
  ].filter((name): name is string => name !== null);

  if (!baseUrl || !model) {
    return {
      mode: "mock",
      reason: `已请求在线模式，但缺少 ${missing.join("、")}，继续使用本地规则模拟。`,
    };
  }

  const apiKey = env.AI_API_KEY?.trim() || undefined;
  const timeoutMs = Number(env.AI_TIMEOUT_MS);

  return {
    mode: "live",
    baseUrl: baseUrl.replace(/\/+$/, ""),
    model,
    apiKey,
    timeoutMs: Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS,
  };
}

export function toAiStatus(config: AiConfig): AiStatus {
  if (config.mode === "mock") {
    return { mode: "mock", reason: config.reason };
  }

  return { mode: "live", model: config.model, baseUrl: config.baseUrl };
}
