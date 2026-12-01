#!/usr/bin/env node
// verdict-mcp CLI: boots the MCP server over stdio (default) or stateless HTTP.
//
// This entry is the `verdict-mcp` bin; running it starts a transport. It is NOT
// the package's import entry: `exports` maps the root import to
// dist/server.js, which exposes `createServer()` without booting anything,
// so importing the package from another process never opens stdio or a
// listener.
import { createRequire } from "node:module";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer, MODEL } from "./server.js";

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
  VERDICT_MCP_TRANSPORT      Set to http for the HTTP transport
  VERDICT_MCP_AUTH_TOKEN     Required for a non-loopback HTTP bind

Tools:
  verdict_screen   verdict_verify   verdict_noul     verdict_find
  verdict_rerank   verdict_classify verdict_decide   verdict_compare
  verdict_extract  verdict_audit    verdict_review   verdict_gate`;

if (argv.includes("--version") || argv.includes("-v")) {
  console.log(version);
} else if (argv.includes("--help") || argv.includes("-h")) {
  console.log(HELP);
} else if (argv.includes("--http") || process.env.VERDICT_MCP_TRANSPORT === "http") {
  const { serveHttp } = await import("./http.js");
  const { url } = await serveHttp(() => createServer());
  console.error(`[verdict-mcp] ready — model ${MODEL}, stateless HTTP at ${url}`);
} else {
  serveStdio(() => createServer({ readImageFiles: true }));
  console.error(`[verdict-mcp] ready — model ${MODEL}`);
}
