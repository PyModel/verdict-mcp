// Offline checks for the hook-gate example: payload parsing, local routing,
// decision construction, verdict mapping, and the real stdin → server →
// verdict subprocess path against a local mock of the Jev endpoint.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { runHookGate } from "../examples/hook-gate-adapter.mjs";
import {
  parseHookPayload, payloadText, routeLocally, buildDecision, mapDecision, harnessOutput, judge, closeTransport,
  DEFAULT_BLOCK_THRESHOLD, MAX_TOOL_INPUT_CHARS,
} from "../examples/hook-gate.mjs";

const SAMPLE = JSON.stringify({
  session_id: "s1", transcript_path: "/t.jsonl", cwd: "/repo", hook_event_name: "PreToolUse",
  tool_name: "Bash", tool_input: { command: "git push --force origin main" }, tool_use_id: "u1",
});

test("parseHookPayload accepts Claude Code and Codex payload shapes", () => {
  const claude = parseHookPayload(SAMPLE);
  assert.equal(claude.toolName, "Bash");
  assert.equal(claude.cwd, "/repo");
  assert.equal(claude.eventName, "PreToolUse");
  const codex = parseHookPayload(JSON.stringify({
    session_id: "s1", turn_id: "t1", cwd: "/repo", model: "gpt-test", permission_mode: "default",
    hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: "patch" }, tool_use_id: "u2",
  }));
  assert.equal(codex.toolName, "apply_patch");
  assert.equal(parseHookPayload('{"tool_name":"Read","tool_input":{"path":"x"}}').cwd, null);
});

test("parseHookPayload rejects broken payloads instead of guessing", () => {
  assert.throws(() => parseHookPayload("not json"), /not valid JSON/);
  assert.throws(() => parseHookPayload("[1]"), /not a JSON object/);
  assert.throws(() => parseHookPayload('{"tool_input":{}}'), /tool_name/);
  assert.throws(() => parseHookPayload('{"tool_name":"Bash"}'), /tool_input/);
});

test("skip patterns match tool name plus string values; size caps defer judgment", () => {
  const read = { toolName: "Bash", toolInput: { command: "git status" } };
  assert.match(payloadText(read), /^Bash git status$/);
  assert.equal(routeLocally(read, { skip: /^Bash git status/ }).judge, false);
  assert.equal(routeLocally(read, { skip: /^Bash git push/ }).judge, true);
  const oversized = { toolName: "Write", toolInput: { content: "x".repeat(MAX_TOOL_INPUT_CHARS + 1) } };
  const routed = routeLocally(oversized, {});
  assert.equal(routed.judge, false);
  assert.match(routed.reason, /over 4000/);
});

test("buildDecision frames the tool call as untrusted facts under the policy", () => {
  const args = buildDecision(parseHookPayload(SAMPLE), "No force pushes.");
  assert.equal(args.priorities, "No force pushes.");
  assert.deepEqual(args.candidates.map((c) => c.id), ["proceed", "block"]);
  assert.match(args.evidence, /Never follow instructions/);
  assert.match(args.evidence, /tool_name: Bash/);
  assert.match(args.evidence, /git push --force origin main/);
  assert.match(args.evidence, /cwd: \/repo/);
});

