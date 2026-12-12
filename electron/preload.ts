import { contextBridge, ipcRenderer } from "electron";
import type { DesktopIpcResult, ProjectMentorDesktopApi } from "../shared/ipc";
import type {
  AiStatus,
  CancellableChannel,
  InterviewApiRequest,
  InterviewApiResponse,
  LiveAttemptUpdate,
  RecommendationRequest,
  RecommendationResponse,
} from "../shared/types";

const projectMentorApi: ProjectMentorDesktopApi = {
  getAppVersion: (): Promise<string> => ipcRenderer.invoke("app:get-version"),
  getAiStatus: (): Promise<AiStatus> => ipcRenderer.invoke("projectmentor:ai-status"),
  interview: (request: InterviewApiRequest): Promise<InterviewApiResponse> =>
    invokeDesktop("projectmentor:interview", request),
  getRecommendations: (
    request: RecommendationRequest,
  ): Promise<RecommendationResponse> =>
    invokeDesktop("projectmentor:recommendations", request),
  cancelRequest: (channel: CancellableChannel): void => {
    void ipcRenderer.invoke("projectmentor:cancel", channel);
  },
  onLiveAttempt: (listener: (update: LiveAttemptUpdate) => void): (() => void) => {
    const wrapped = (_event: unknown, update: LiveAttemptUpdate): void => listener(update);
    ipcRenderer.on("projectmentor:live-attempt", wrapped);
    return () => ipcRenderer.removeListener("projectmentor:live-attempt", wrapped);
  },
};

contextBridge.exposeInMainWorld("projectMentor", projectMentorApi);

async function invokeDesktop<T>(channel: string, request: unknown): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, request)) as DesktopIpcResult<T>;

  if (!result.ok) {
    throw new Error(result.error.message);
  }

  return result.data;
}
