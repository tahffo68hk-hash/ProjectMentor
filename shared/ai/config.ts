import type { AiStatus } from "../types";

export type AiEnv = Record<string, string | undefined>;

export type LiveAiConfig = {
  mode: "live";
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** Per-attempt limit, covering both the response headers and the body. */
  timeoutMs: number;
  /** Upper bound for all attempts of one request, including backoff waits. */
  totalTimeoutMs: number;
  maxRetries: number;
  retryBaseDelayMs: number;
  maxResponseBytes: number;
  /** Overrides the per-request max_tokens defaults when set. */
  maxTokens?: number;
};

export type AiConfig = { mode: "mock"; reason: string } | LiveAiConfig;

export const LIVE_DEFAULTS = {
  timeoutMs: 30_000,
  totalTimeoutMs: 60_000,
  maxRetries: 2,
  retryBaseDelayMs: 500,
  maxResponseBytes: 1_000_000,
} as const;

const MAX_RETRIES_CAP = 5;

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

  const timeoutMs = positiveInt(env.AI_TIMEOUT_MS) ?? LIVE_DEFAULTS.timeoutMs;
  const totalTimeoutMs = Math.max(
    positiveInt(env.AI_TOTAL_TIMEOUT_MS) ?? LIVE_DEFAULTS.totalTimeoutMs,
    timeoutMs,
  );
  const retries = nonNegativeInt(env.AI_MAX_RETRIES);

  return {
    mode: "live",
    baseUrl: baseUrl.replace(/\/+$/, ""),
    model,
    apiKey: env.AI_API_KEY?.trim() || undefined,
    timeoutMs,
    totalTimeoutMs,
    maxRetries: Math.min(retries ?? LIVE_DEFAULTS.maxRetries, MAX_RETRIES_CAP),
    retryBaseDelayMs: LIVE_DEFAULTS.retryBaseDelayMs,
    maxResponseBytes:
      positiveInt(env.AI_MAX_RESPONSE_BYTES) ?? LIVE_DEFAULTS.maxResponseBytes,
    maxTokens: positiveInt(env.AI_MAX_TOKENS),
  };
}

export function toAiStatus(config: AiConfig): AiStatus {
  if (config.mode === "mock") {
    return { mode: "mock", reason: config.reason };
  }

  return { mode: "live", model: config.model, baseUrl: withoutCredentials(config.baseUrl) };
}

function withoutCredentials(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    url.username = "";
    url.password = "";
    return url.toString().replace(/\/+$/, "");
  } catch {
    return rawUrl;
  }
}

function positiveInt(value: string | undefined): number | undefined {
  const parsed = nonNegativeInt(value);
  return parsed && parsed > 0 ? parsed : undefined;
}

function nonNegativeInt(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}
