import type { AiConfig } from "./config";

export type FetchLike = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

type LiveConfig = Extract<AiConfig, { mode: "live" }>;

type JsonCompletionRequest = {
  systemPrompt: string;
  userContent: string;
  temperature: number;
};

export async function requestJsonCompletion(
  config: LiveConfig,
  request: JsonCompletionRequest,
  fetchImpl: FetchLike,
): Promise<unknown> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };

  // Local OpenAI-compatible servers (Ollama, LM Studio) accept requests without a key.
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);

  let response: Awaited<ReturnType<FetchLike>>;

  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        temperature: request.temperature,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: request.systemPrompt },
          { role: "user", content: request.userContent },
        ],
      }),
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`模型接口在 ${config.timeoutMs}ms 内没有响应。`);
    }

    throw new Error(
      `无法连接模型接口：${error instanceof Error ? error.message : String(error)}。`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    throw new Error(`模型接口返回 HTTP ${response.status}。`);
  }

  const completion = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = completion?.choices?.[0]?.message?.content;

  if (typeof content !== "string" || content.trim().length === 0) {
    throw new Error("模型接口返回了空内容。");
  }

  try {
    return JSON.parse(stripCodeFence(content));
  } catch {
    throw new Error("模型返回的内容不是合法 JSON。");
  }
}

function stripCodeFence(content: string): string {
  const match = content.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return match ? match[1] : content;
}
