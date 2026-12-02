import assert from "node:assert/strict";
import { test } from "node:test";
import { callerName } from "./caller.mjs";

test("e2e client is named after the agent that launched it", () => {
  assert.equal(callerName({ CLAUDECODE: "1" }), "claude-code");
  assert.equal(callerName({ CODEX_THREAD_ID: "t1" }), "codex-mcp-client");
  assert.equal(callerName({ GEMINI_CLI: "1" }), "gemini-cli");
  assert.equal(callerName({ OPENCODE: "1" }), "opencode");
  assert.equal(callerName({ VERDICT_MCP_CLIENT: " cursor ", CLAUDECODE: "1" }), "cursor");
  assert.equal(callerName({}), "verdict-mcp-e2e");
});
