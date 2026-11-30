// Opt-in stateless Streamable HTTP transport (`verdict-mcp --http`).
//
// Serves MCP 2026-07-28 per request and 2025-era clients through the SDK's
// stateless fallback: no sessions, no Mcp-Session-Id, nothing held between
// requests, so any number of replicas can sit behind a plain load balancer.
import { createServer as createNodeServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";

const LOOPBACK_DEFAULT = "127.0.0.1";

// Fixed-string rejection: never echo the rejected Host/Origin back (reflection
// of attacker-controlled values), unlike the SDK's guards.
const FORBIDDEN_BODY = JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Forbidden" }, id: null });
function forbidden(res: import("node:http").ServerResponse) {
  res.writeHead(403, { "content-type": "application/json" }).end(FORBIDDEN_BODY);
}

function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  let hostname = host.toLowerCase();
  const bracketed = hostname.match(/^\[(.+)\](?::\d+)?$/);
  if (bracketed) hostname = bracketed[1];
  else hostname = hostname.replace(/:\d+$/, "");
  return hostname === "127.0.0.1" || hostname === "::1" || hostname === "localhost";
}

function isLoopbackOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    return isLoopbackHost(new URL(origin).host);
  } catch {
    return false;
  }
}

