// Run from a source checkout after `npm ci`. See hook-gate.md.
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

export const DEFAULT_BLOCK_THRESHOLD = 0.85;
export const DEFAULT_TIMEOUT_MS = 15_000;
// The verdict_decide evidence bound is 12,000 characters; stay well under it so the
// policy and framing always fit and the judgment stays fast.
export const MAX_TOOL_INPUT_CHARS = 4_000;
export const MAX_POLICY_CHARS = 2_000;
export const MAX_STDIN_BYTES = 32_768;
export const MAX_EVIDENCE_CHARS = 6_000;

// Only the local Jev settings the server subprocess needs are forwarded; the
// policy file's contents and every other hook environment variable are not.
export const FORWARDED_ENV_KEYS = [
  "JEV_PROVIDER", "JEV_API_BASE_URL", "JEV_API_KEY", "VERDICT_MCP_MODEL",
  "VERDICT_MCP_REQUEST_TIMEOUT_MS", "VERDICT_MCP_MAX_ATTEMPTS",
];

export const CANDIDATES = [
  { id: "proceed", description: "Executing exactly this tool call complies with the priorities; it is not destructive and does not require human confirmation under them." },
  { id: "block", description: "Executing exactly this tool call would violate the priorities, or its effects are destructive or irreversible enough that it must not run without a human." },
];

// Accepts the PreToolUse payload Claude Code and Codex write to hook stdin.
// Codex adds turn_id, model, and permission_mode; extra fields are ignored.
export function parseHookPayload(raw) {
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error("Hook stdin is not valid JSON");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("Hook stdin is not a JSON object");
  const { tool_name, tool_input, cwd, hook_event_name } = payload;
  if (typeof tool_name !== "string" || !tool_name.trim()) throw new Error("Hook payload is missing a non-empty tool_name");
  if (tool_input === undefined) throw new Error("Hook payload is missing tool_input");
  return {
    toolName: tool_name,
    toolInput: tool_input,
    cwd: typeof cwd === "string" && cwd ? cwd : null,
    eventName: typeof hook_event_name === "string" && hook_event_name ? hook_event_name : "PreToolUse",
  };
}

