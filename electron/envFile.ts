import fs from "node:fs";
import { parseEnv } from "node:util";

export type EnvFileResult =
  | { status: "missing"; path: string }
  | { status: "loaded"; path: string; applied: string[]; overriddenByShell: string[] }
  | { status: "error"; path: string; message: string };

// Only AI_* keys are read so a stray .env cannot change unrelated Electron or
// Node behaviour. Variables already set in the shell win over the file.
export function loadAiEnvFile(
  filePath: string,
  target: Record<string, string | undefined>,
): EnvFileResult {
  let text: string;

  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { status: "missing", path: filePath };
    }
    return { status: "error", path: filePath, message: (error as Error).message };
  }

  const parsed = parseEnv(text) as Record<string, string>;
  const applied: string[] = [];
  const overriddenByShell: string[] = [];

  for (const [key, value] of Object.entries(parsed)) {
    if (!key.startsWith("AI_")) continue;

    if (target[key] !== undefined) {
      overriddenByShell.push(key);
      continue;
    }

    target[key] = value;
    applied.push(key);
  }

  return {
    status: "loaded",
    path: filePath,
    applied: applied.sort(),
    overriddenByShell: overriddenByShell.sort(),
  };
}

/** One log line with variable names only; values never leave the main process. */
export function describeEnvFileResult(result: EnvFileResult): string {
  switch (result.status) {
    case "missing":
      return `No .env at ${result.path}; using shell environment only.`;
    case "error":
      return `Could not read ${result.path}: ${result.message}`;
    case "loaded": {
      const applied = result.applied.length > 0 ? result.applied.join(", ") : "none";
      const shell =
        result.overriddenByShell.length > 0
          ? ` (shell kept: ${result.overriddenByShell.join(", ")})`
          : "";
      return `Loaded ${applied} from ${result.path}${shell}.`;
    }
  }
}
