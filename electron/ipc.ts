import { app, ipcMain, type IpcMainInvokeEvent } from "electron";
import { resolveAiConfig, toAiStatus } from "../shared/ai/config";
import type { ProviderDeps } from "../shared/ai/interviewProvider";
import {
  failure,
  handleInterview,
  handleRecommendations,
  isTrustedRendererUrl,
} from "./handlers";

const INTERVIEW_CHANNEL = "projectmentor:interview";
const RECOMMENDATIONS_CHANNEL = "projectmentor:recommendations";
const AI_STATUS_CHANNEL = "projectmentor:ai-status";

export function registerProjectMentorIpc(): void {
  const deps: ProviderDeps = {
    config: resolveAiConfig(process.env),
    fetchImpl: fetch,
  };

  ipcMain.handle("app:get-version", (event) => {
    if (!isTrustedRenderer(event)) {
      throw new Error("请求来源不受信任。");
    }

    return app.getVersion();
  });

  ipcMain.handle(AI_STATUS_CHANNEL, (event) => {
    if (!isTrustedRenderer(event)) {
      throw new Error("请求来源不受信任。");
    }

    return toAiStatus(deps.config);
  });

  ipcMain.handle(INTERVIEW_CHANNEL, (event, value: unknown) => {
    if (!isTrustedRenderer(event)) {
      return failure("INVALID_REQUEST", "请求来源不受信任。");
    }

    return handleInterview(value, deps);
  });

  ipcMain.handle(RECOMMENDATIONS_CHANNEL, (event, value: unknown) => {
    if (!isTrustedRenderer(event)) {
      return failure("INVALID_REQUEST", "请求来源不受信任。");
    }

    return handleRecommendations(value, deps);
  });
}

function isTrustedRenderer(event: IpcMainInvokeEvent): boolean {
  return isTrustedRendererUrl(event.senderFrame?.url ?? "");
}
