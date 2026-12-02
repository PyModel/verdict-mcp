export function callerName(env = process.env) {
  const explicit = env.VERDICT_MCP_CLIENT?.trim();
  if (explicit) return explicit;
  if (env.CLAUDECODE === "1" || env.CLAUDE_CODE_ENTRYPOINT) return "claude-code";
  if (env.CODEX_THREAD_ID || env.CODEX_SANDBOX || env.CODEX_SANDBOX_NETWORK_DISABLED) return "codex-mcp-client";
  if (env.GEMINI_CLI) return "gemini-cli";
  if (env.OPENCODE) return "opencode";
  return "verdict-mcp-e2e";
}
