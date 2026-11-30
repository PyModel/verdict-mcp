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

export async function serveHttp(factory: () => McpServer, env: NodeJS.ProcessEnv = process.env) {
  // Loopback by default: binding a public interface is an explicit act.
  const host = env.HOST || LOOPBACK_DEFAULT;
  const port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("PORT must be an integer between 0 and 65535");
  }
  const token = Buffer.from(env.VERDICT_MCP_AUTH_TOKEN ?? "");
  const maxInFlight = Number(env.VERDICT_MCP_MAX_CONCURRENCY ?? 16);
  // Opt-in for clients that can only be configured with a URL (claude.ai custom
  // connectors, some cloud agents): the token may also arrive as /mcp/<token>.
  const pathToken = env.VERDICT_MCP_PATH_TOKEN === "1";
  // The server spends the operator's Jev key on every call; never expose it unauthenticated.
  if (token.length === 0 && !isLoopbackHost(host)) {
    throw new Error("VERDICT_MCP_AUTH_TOKEN is required when HTTP mode binds a non-loopback HOST");
  }
  if (pathToken && token.length === 0) {
    throw new Error("VERDICT_MCP_PATH_TOKEN requires VERDICT_MCP_AUTH_TOKEN");
  }
  // The path form compares the segment raw, so a token containing characters
  // a client may percent-encode could never match. Refuse at startup instead.
  if (pathToken && /[^\w.\-~]/.test(env.VERDICT_MCP_AUTH_TOKEN ?? "")) {
    throw new Error("VERDICT_MCP_PATH_TOKEN requires a URL-safe token (letters, digits, . _ - ~)");
  }
  if (!Number.isInteger(maxInFlight) || maxInFlight < 1) {
    throw new Error("VERDICT_MCP_MAX_CONCURRENCY must be a positive integer");
  }

