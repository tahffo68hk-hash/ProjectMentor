import type { ChatMessage as ChatMessageType } from "@/types/chat";

type ChatMessageProps = {
  message: ChatMessageType;
};

const sourceLabel = {
  ai: "模型生成",
  fallback: "本地规则",
} as const;

export default function ChatMessage({ message }: ChatMessageProps) {
  const isUser = message.role === "user";

  return (
    <div className={isUser ? "flex justify-end" : "flex justify-start"}>
      <article
        className={
          isUser
            ? "max-w-2xl rounded-2xl rounded-tr-sm bg-zinc-950 px-5 py-4 text-white shadow-sm"
            : "max-w-2xl rounded-2xl rounded-tl-sm border border-zinc-200 bg-white px-5 py-4 text-zinc-900 shadow-sm"
        }
      >
        <p className={isUser ? "mb-2 text-sm font-semibold text-zinc-200" : "mb-2 flex items-center gap-2 text-sm font-semibold text-zinc-500"}>
          {isUser ? "你" : "创业导师"}
          {!isUser && message.source ? (
            <span
              className={
                message.source === "ai"
                  ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                  : "rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700"
              }
            >
              {sourceLabel[message.source]}
            </span>
          ) : null}
        </p>
        <p className="whitespace-pre-wrap leading-7">{message.content}</p>
      </article>
    </div>
  );
}
