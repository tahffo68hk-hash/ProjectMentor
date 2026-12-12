import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { describeEnvFileResult, loadAiEnvFile } from "../electron/envFile";

function writeEnv(contents: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pm-env-"));
  const file = path.join(dir, ".env");
  fs.writeFileSync(file, contents);
  return file;
}

describe("loadAiEnvFile", () => {
  it("applies AI_* keys, ignores everything else, and keeps shell values", () => {
    const file = writeEnv(
      [
        "# live mode against a local server",
        "AI_MOCK_MODE=false",
        'AI_BASE_URL="http://localhost:11434/v1"',
        "AI_MODEL=qwen2.5",
        "AI_API_KEY=sk-from-file-not-real",
        "NODE_OPTIONS=--inspect",
        "ELECTRON_RUN_AS_NODE=1",
      ].join("\n"),
    );
    const env: Record<string, string | undefined> = { AI_MODEL: "from-shell" };

    const result = loadAiEnvFile(file, env);

    expect(env).toEqual({
      AI_MODEL: "from-shell",
      AI_MOCK_MODE: "false",
      AI_BASE_URL: "http://localhost:11434/v1",
      AI_API_KEY: "sk-from-file-not-real",
    });
    expect(result).toEqual({
      status: "loaded",
      path: file,
      applied: ["AI_API_KEY", "AI_BASE_URL", "AI_MOCK_MODE"],
      overriddenByShell: ["AI_MODEL"],
    });
  });

  it("logs variable names but never values", () => {
    const file = writeEnv("AI_API_KEY=sk-from-file-not-real\nAI_MODEL=m");
    const line = describeEnvFileResult(loadAiEnvFile(file, {}));

    expect(line).toContain("AI_API_KEY, AI_MODEL");
    expect(line).not.toContain("sk-from-file-not-real");
  });

  it("treats a missing file as a no-op", () => {
    const env = {};
    const result = loadAiEnvFile(path.join(os.tmpdir(), "does-not-exist", ".env"), env);

    expect(result.status).toBe("missing");
    expect(env).toEqual({});
  });
});
