import { app, ipcMain, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import { resolveAiConfig, toAiStatus } from "../shared/ai/config";
import type { ProviderDeps } from "../shared/ai/interviewProvider";
import { describeEnvFileResult, loadAiEnvFile } from "./envFile";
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
  const envFile = loadAiEnvFile(aiEnvFilePath(), process.env);
  const deps: ProviderDeps = {
    config: resolveAiConfig(process.env),
    fetchImpl: fetch,
  };
  const status = toAiStatus(deps.config);

  console.info(`[ProjectMentor] ${describeEnvFileResult(envFile)}`);
  console.info(
    status.mode === "live"
      ? `[ProjectMentor] AI mode: live (${status.model} at ${status.baseUrl})`
      : `[ProjectMentor] AI mode: mock (${status.reason})`,
  );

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

    return status;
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

// Development reads the repo-root .env; a packaged app reads <userData>/.env,
// because there is no repo next to an installed executable.
function aiEnvFilePath(): string {
  return app.isPackaged
    ? path.join(app.getPath("userData"), ".env")
    : path.join(app.getAppPath(), ".env");
}

function isTrustedRenderer(event: IpcMainInvokeEvent): boolean {
  return isTrustedRendererUrl(event.senderFrame?.url ?? "");
}
