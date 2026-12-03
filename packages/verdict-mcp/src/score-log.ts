import { appendFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import type { ShadowScore } from "./screen-side.js";

export interface ScreenScore {
  status: "ok" | "invalid_response"; injection: number | null; substance: number | null; relevance: number | null;
  action: "pass" | "review" | "block" | "skip"; review_at: number; block_at: number;
  provider: string; model: string; mode: string | null; chars: number; images: number; screen_id?: string;
}

export function scoreLogPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env.VERDICT_MCP_SCORE_LOG;
  if (!value) return undefined;
  if (!isAbsolute(value)) throw new Error("VERDICT_MCP_SCORE_LOG must be an absolute file path.");
  return value;
}

let warned = false;

export async function logScreenScore(path: string | undefined, score: ScreenScore | ShadowScore, now = new Date()): Promise<void> {
  if (!path) return;
  try { await appendFile(path, `${JSON.stringify({ ts: now.toISOString(), tool: "verdict_screen", ...score })}\n`, { mode: 0o600 }); }
  catch (e) { if (!warned) { warned = true; process.stderr.write(`verdict-mcp: VERDICT_MCP_SCORE_LOG write failed (${(e as Error).message}); screening continues without the log.\n`); } }
}
