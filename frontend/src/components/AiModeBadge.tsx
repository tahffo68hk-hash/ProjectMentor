"use client";

import { useEffect, useState } from "react";
import { getAiStatus } from "@/lib/rendererApi";
import type { AiStatus } from "@/types/chat";

export default function AiModeBadge() {
  const [status, setStatus] = useState<AiStatus | null>(null);

  useEffect(() => {
    let cancelled = false;

    getAiStatus()
      .then((nextStatus) => {
        if (!cancelled) setStatus(nextStatus);
      })
      .catch(() => {
        if (!cancelled) {
          setStatus({ mode: "mock", reason: "无法读取模型配置，使用本地规则模拟。" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (!status) {
    return null;
  }

  if (status.mode === "live") {
    return (
      <span
        title={status.baseUrl}
        className="inline-flex rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800"
      >
        在线模型：{status.model}
      </span>
    );
  }

  return (
    <span
      title={status.reason}
      className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800"
    >
      演示模式：本地规则模拟，非模型输出
    </span>
  );
}
