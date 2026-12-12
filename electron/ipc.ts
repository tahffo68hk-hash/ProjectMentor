import { app, ipcMain, type IpcMainInvokeEvent } from "electron";
import path from "node:path";
import { resolveAiConfig, toAiStatus } from "../shared/ai/config";
import type { ProviderDeps } from "../shared/ai/interviewProvider";
import type { CancellableChannel, LiveAttemptUpdate } from "../shared/types";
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
const CANCEL_CHANNEL = "projectmentor:cancel";
const LIVE_ATTEMPT_CHANNEL = "projectmentor:live-attempt";

export function registerProjectMentorIpc(): void {
  const envFile = loadAiEnvFile(aiEnvFilePath(), process.env);
  const baseDeps: ProviderDeps = {
    config: resolveAiConfig(process.env),
    fetchImpl: fetch,
  };
  const status = toAiStatus(baseDeps.config);
  const inflight = new Map<CancellableChannel, AbortController>();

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

  ipcMain.handle(CANCEL_CHANNEL, (event, channel: unknown) => {
    if (!isTrustedRenderer(event)) {
      return;
    }

    if (channel === "interview" || channel === "recommendations") {
      inflight.get(channel)?.abort();
    }
  });

  ipcMain.handle(INTERVIEW_CHANNEL, (event, value: unknown) => {
    if (!isTrustedRenderer(event)) {
      return failure("INVALID_REQUEST", "请求来源不受信任。");
    }

    const deps = beginRequest(event, "interview", baseDeps, inflight);
    return handleInterview(value, deps).finally(() => finishRequest(inflight, "interview", deps));
  });

  ipcMain.handle(RECOMMENDATIONS_CHANNEL, (event, value: unknown) => {
    if (!isTrustedRenderer(event)) {
      return failure("INVALID_REQUEST", "请求来源不受信任。");
    }

    const deps = beginRequest(event, "recommendations", baseDeps, inflight);
    return handleRecommendations(value, deps).finally(() =>
      finishRequest(inflight, "recommendations", deps),
    );
  });
}

function beginRequest(
  event: IpcMainInvokeEvent,
  channel: CancellableChannel,
  baseDeps: ProviderDeps,
  inflight: Map<CancellableChannel, AbortController>,
): ProviderDeps {
  inflight.get(channel)?.abort();
  const controller = new AbortController();
  inflight.set(channel, controller);

  return {
    ...baseDeps,
    signal: controller.signal,
    onAttempt: (notice) => {
      if (event.sender.isDestroyed()) return;

      const update: LiveAttemptUpdate = { channel, notice };
      event.sender.send(LIVE_ATTEMPT_CHANNEL, update);
    },
  };
}

function finishRequest(
  inflight: Map<CancellableChannel, AbortController>,
  channel: CancellableChannel,
  deps: ProviderDeps,
): void {
  if (inflight.get(channel)?.signal === deps.signal) {
    inflight.delete(channel);
  }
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
