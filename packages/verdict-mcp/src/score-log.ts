import { appendFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { ShadowScore } from "./screen-side.js";

export interface ScreenScore {
  status: "ok" | "invalid_response";
  injection: number | null;
  substance: number | null;
  relevance: number | null;
  action: "pass" | "review" | "block" | "skip";
  review_at: number;
  block_at: number;
  provider: string;
  model: string;
  mode: string | null;
  chars: number;
  images: number;
  screen_id?: string;
}

export function scoreLogPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env.VERDICT_MCP_SCORE_LOG;
  if (value === undefined || value === "") return undefined;
  if (!isAbsolute(value)) throw new Error("VERDICT_MCP_SCORE_LOG must be an absolute file path.");
  return value;
}

let warnedWriteFailure = false;

export async function logScreenScore(
  path: string | undefined,
  score: ScreenScore | ShadowScore,
  now: Date = new Date(),
): Promise<void> {
  if (!path) return;
  const line = `${JSON.stringify({ ts: now.toISOString(), tool: "verdict_screen", ...score })}\n`;
  try {
    await appendFile(path, line, { mode: 0o600 });
  } catch (error) {
    if (!warnedWriteFailure) {
      warnedWriteFailure = true;
      process.stderr.write(
        `verdict-mcp: VERDICT_MCP_SCORE_LOG write failed (${(error as Error).message}); screening continues without the log.\n`,
      );
    }
  }
}
