import type { LiveAiConfig } from "./config";

export type FetchLike = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<Response>;

type JsonCompletionRequest = {
  systemPrompt: string;
  userContent: string;
  temperature: number;
  maxTokens: number;
};

const MAX_RETRY_DELAY_MS = 10_000;
// Do not start an attempt that has less than this left before the overall deadline.
const MIN_ATTEMPT_MS = 250;
const PERMANENT_NETWORK_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ERR_INVALID_URL"]);

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export async function requestJsonCompletion(
  config: LiveAiConfig,
  request: JsonCompletionRequest,
  fetchImpl: FetchLike,
): Promise<unknown> {
  const deadline = Date.now() + config.totalTimeoutMs;
  const body = JSON.stringify({
    model: config.model,
    temperature: request.temperature,
    max_tokens: config.maxTokens ?? request.maxTokens,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: request.systemPrompt },
      { role: "user", content: request.userContent },
    ],
  });

  let content: string;

  for (let attempt = 0; ; attempt += 1) {
    const remaining = deadline - Date.now();

    try {
      content = await attemptOnce(config, body, fetchImpl, Math.min(config.timeoutMs, remaining));
      break;
    } catch (error) {
      const failure = toProviderError(error);
      const delay = Math.min(
        failure.retryAfterMs ?? config.retryBaseDelayMs * 2 ** attempt,
        MAX_RETRY_DELAY_MS,
      );
      const canRetry =
        failure.retryable &&
        attempt < config.maxRetries &&
        Date.now() + delay + MIN_ATTEMPT_MS < deadline;

      if (!canRetry) {
        throw attempt === 0
          ? failure
          : new ProviderError(`${failure.message}（共尝试 ${attempt + 1} 次）`, false);
      }

      await sleep(delay);
    }
  }

  try {
    return JSON.parse(stripCodeFence(content));
  } catch {
    throw new ProviderError("模型返回的内容不是合法 JSON。", false);
  }
}

async function attemptOnce(
  config: LiveAiConfig,
  body: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  // Local OpenAI-compatible servers (Ollama, LM Studio) accept requests without a key.
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const timeoutError = () => new ProviderError(`模型接口在 ${timeoutMs}ms 内没有完成响应。`, true);

  try {
    let response: Response;

    try {
      response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) throw timeoutError();
      throw networkError(error);
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      const transient = response.status === 429 || response.status >= 500;
      throw new ProviderError(
        `模型接口返回 HTTP ${response.status}。`,
        transient,
        transient ? parseRetryAfter(response.headers.get("retry-after")) : undefined,
      );
    }

    const text = await readCapped(response, config.maxResponseBytes, controller.signal, timeoutError);
    return extractContent(text);
  } finally {
    clearTimeout(timer);
  }
}

async function readCapped(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
  onAbort: () => ProviderError,
): Promise<string> {
  const tooLarge = () =>
    new ProviderError(`模型接口响应超过 ${maxBytes} 字节上限，已中止读取。`, false);

  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }

  if (!response.body) return "";

  const reader = response.body.getReader();
  const aborted = new Promise<never>((_resolve, reject) => {
    if (signal.aborted) reject(onAbort());
    signal.addEventListener("abort", () => reject(onAbort()), { once: true });
  });
  aborted.catch(() => undefined);

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;

      total += value.byteLength;
      if (total > maxBytes) throw tooLarge();
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    // Real fetch bodies reject with their own AbortError when the signal fires.
    throw signal.aborted && !(error instanceof ProviderError) ? onAbort() : error;
  }

  return new TextDecoder().decode(concat(chunks, total));
}

function extractContent(text: string): string {
  let completion: {
    choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
  };

  try {
    completion = JSON.parse(text);
  } catch {
    throw new ProviderError("模型接口返回的不是合法 JSON 响应。", false);
  }

  const choice = completion?.choices?.[0];

  if (choice?.finish_reason === "length") {
    throw new ProviderError("模型输出达到 max_tokens 上限被截断。", false);
  }

  const content = choice?.message?.content;

  if (typeof content !== "string" || content.trim().length === 0) {
    throw new ProviderError("模型接口返回了空内容。", false);
  }

  return content;
}

function networkError(error: unknown): ProviderError {
  const cause = (error as { cause?: { code?: unknown } } | undefined)?.cause;
  const code = typeof cause?.code === "string" ? cause.code : undefined;
  const message = error instanceof Error ? error.message : String(error);

  return new ProviderError(
    `无法连接模型接口：${message}${code ? `（${code}）` : ""}。`,
    !code || !PERMANENT_NETWORK_CODES.has(code),
  );
}

function toProviderError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  return new ProviderError(error instanceof Error ? error.message : String(error), false);
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;

  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function stripCodeFence(content: string): string {
  const match = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return match ? match[1] : content;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
