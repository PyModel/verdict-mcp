#!/usr/bin/env node
import { createRequire } from "node:module";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };
const argv = process.argv.slice(2);
const HELP = `verdict-mcp ${version}

Local judgment tools for coding agents, over MCP.

Usage:
  verdict-mcp [--http]
  verdict-mcp --upgrade [--check]

Options:
  --http          Serve stateless Streamable HTTP instead of stdio
  --upgrade       Upgrade global @pymodel/verdict-mcp to latest (add --check to only check)
  -h, --help      Show this help
  -v, --version   Show the version

Environment:
  JEV_API_BASE_URL             Required Jev-compatible endpoint
  JEV_API_KEY                  Optional bearer token for the endpoint
  JEV_PROVIDER                 local | typesafe | openrouter | cloudflare | vercel
  VERDICT_MCP_MODEL            Model slug (default: jev-latest)
  VERDICT_MCP_DECISION_MODE    separate | isolated (local Decider only; leave unset for Clef 2)
  VERDICT_MCP_SCORE_LOG        Absolute JSONL path for verdict_screen scores, no text (experimental)
  VERDICT_MCP_SCREEN_SIDE      off | shadow: log a learned side score per screen, never acting on it (experimental)
  VERDICT_MCP_CACHE_TTL_MS     Optional positive ms TTL for opt-in exact-call cache (default: 0, off)
  VERDICT_MCP_NO_UPDATE_CHECK  Set to 1 to disable the background 24h update notice
  VERDICT_MCP_TRANSPORT        Set to http for the HTTP transport
  VERDICT_MCP_AUTH_TOKEN       Required for a non-loopback HTTP bind

Tools:
  verdict_screen   verdict_verify   verdict_noul     verdict_find
  verdict_rerank   verdict_classify verdict_decide   verdict_compare
  verdict_extract  verdict_audit    verdict_review   verdict_gate`;

if (argv.includes("--version") || argv.includes("-v")) console.log(version);
else if (argv.includes("--help") || argv.includes("-h")) console.log(HELP);
else if (argv.includes("--upgrade") || argv[0] === "upgrade" || argv[0] === "check-update") {
  const { runUpgrade } = await import("./update.js");
  process.exitCode = await runUpgrade(version, { checkOnly: argv.includes("--check") || argv[0] === "check-update" });
} else {
  const { createServer, defaultRuntime, MODEL, scheduleUpdateCheck, serveHttp, serveStdio } = await import("./cli-runtime.js");
  const stopUpdateCheck = scheduleUpdateCheck(version);
  if (argv.includes("--http") || process.env.VERDICT_MCP_TRANSPORT === "http") {
    const { url } = await serveHttp(() => createServer({ runtime: defaultRuntime }), process.env, () => { stopUpdateCheck(); defaultRuntime.close(); });
    console.error(`[verdict-mcp] ready — requested model ${MODEL}, stateless HTTP at ${url}`);
  } else {
    process.stdin.once("end", stopUpdateCheck);
    process.stdin.once("close", stopUpdateCheck);
    serveStdio(() => createServer({ readImageFiles: true, runtime: defaultRuntime }));
    console.error(`[verdict-mcp] ready — requested model ${MODEL}`);
  }
}
