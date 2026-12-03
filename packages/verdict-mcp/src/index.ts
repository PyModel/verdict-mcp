#!/usr/bin/env node
import { createRequire } from "node:module";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };
const argv = process.argv.slice(2);
const HELP = `verdict-mcp ${version}

Local judgment tools for coding agents, over MCP.

Usage:
  verdict-mcp [--http]

Options:
  --http          Serve stateless Streamable HTTP instead of stdio
  -h, --help      Show this help
  -v, --version   Show the version

Environment:
  JEV_API_BASE_URL           Required Jev-compatible endpoint
  JEV_API_KEY                Optional bearer token for the endpoint
  JEV_PROVIDER               local | typesafe | openrouter | cloudflare | vercel
  VERDICT_MCP_MODEL          Model slug (default: jev-latest)
  VERDICT_MCP_DECISION_MODE  separate | isolated (local Verdict server only; experimental)
  VERDICT_MCP_SCORE_LOG      Absolute JSONL path for verdict_screen scores, no text (experimental)
  VERDICT_MCP_SCREEN_SIDE    off | shadow: log a learned side score per screen, never acting on it (experimental)
  VERDICT_MCP_CACHE_TTL_MS   Optional positive ms TTL for opt-in exact-call cache (default: 0, off)
  VERDICT_MCP_TRANSPORT      Set to http for the HTTP transport
  VERDICT_MCP_AUTH_TOKEN     Required for a non-loopback HTTP bind

Tools:
  verdict_screen   verdict_verify   verdict_noul     verdict_find
  verdict_rerank   verdict_classify verdict_decide   verdict_compare
  verdict_extract  verdict_audit    verdict_review   verdict_gate`;

if (argv.includes("--version") || argv.includes("-v")) console.log(version);
else if (argv.includes("--help") || argv.includes("-h")) console.log(HELP);
else {
  const { createServer, defaultRuntime, MODEL } = await import("./server.js");
  if (argv.includes("--http") || process.env.VERDICT_MCP_TRANSPORT === "http") {
    const { serveHttp } = await import("./http.js");
    const { url } = await serveHttp(() => createServer({ runtime: defaultRuntime }), process.env, () => defaultRuntime.close());
    console.error(`[verdict-mcp] ready — model ${MODEL}, stateless HTTP at ${url}`);
  } else {
    const { serveStdio } = await import("@modelcontextprotocol/server/stdio");
    serveStdio(() => createServer({ readImageFiles: true, runtime: defaultRuntime }));
    console.error(`[verdict-mcp] ready — model ${MODEL}`);
  }
}
