import { createServer as createNodeServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";

const MAX_HTTP_BODY_BYTES = 30 * 1024 * 1024, MAX_INFLIGHT_BODY_BYTES = 64 * 1024 * 1024;
const FORBIDDEN_BODY = JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Forbidden" }, id: null });

function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const lower = host.toLowerCase(), m = lower.match(/^\[(.+)\](?::\d+)?$/);
  const name = m ? m[1] : lower.replace(/:\d+$/, "");
  return name === "127.0.0.1" || name === "::1" || name === "localhost";
}

const isLoopbackOrigin = (origin: string | undefined) => {
  if (origin === undefined) return true;
  try { return isLoopbackHost(new URL(origin).host); } catch { return false; }
};

export async function serveHttp(factory: () => McpServer, env: NodeJS.ProcessEnv = process.env, onShutdown?: () => void) {
  const host = env.HOST || "127.0.0.1", port = Number(env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("PORT must be an integer between 0 and 65535");
  const token = Buffer.from(env.VERDICT_MCP_AUTH_TOKEN ?? ""), maxInFlight = Number(env.VERDICT_MCP_MAX_CONCURRENCY ?? 16);
  const rawGrace = Number(env.VERDICT_MCP_SHUTDOWN_GRACE_MS ?? 5_000), shutdownGraceMs = Number.isInteger(rawGrace) && rawGrace >= 50 && rawGrace <= 60_000 ? rawGrace : 5_000;
  const pathToken = env.VERDICT_MCP_PATH_TOKEN === "1", onLoopback = isLoopbackHost(host);
  if (!token.length && !onLoopback) throw new Error("VERDICT_MCP_AUTH_TOKEN is required when HTTP mode binds a non-loopback HOST");
  if (pathToken && !token.length) throw new Error("VERDICT_MCP_PATH_TOKEN requires VERDICT_MCP_AUTH_TOKEN");
  if (pathToken && /[^\w.\-~]/.test(env.VERDICT_MCP_AUTH_TOKEN ?? "")) throw new Error("VERDICT_MCP_PATH_TOKEN requires a URL-safe token (letters, digits, . _ - ~)");
  if (!Number.isInteger(maxInFlight) || maxInFlight < 1) throw new Error("VERDICT_MCP_MAX_CONCURRENCY must be a positive integer");

  const eq = (c: string) => { const g = Buffer.from(c); return g.length === token.length && timingSafeEqual(g, token); };
  const authOk = (h: string | undefined, p: string | undefined) => !token.length || (p !== undefined ? eq(p) : eq(h?.startsWith("Bearer ") ? h.slice(7) : ""));
  const logError = (e: Error) => console.error(`[verdict-mcp] http: ${e.message}`);
  const handler = createMcpHandler(factory, { maxSubscriptions: 0, maxRequestBodySize: MAX_HTTP_BODY_BYTES, onerror: logError });
  const mcp = toNodeHandler(handler, { maxRequestBodySize: MAX_HTTP_BODY_BYTES, onerror: logError });

  let inFlight = 0, inFlightBytes = 0;
  const server = createNodeServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    const fromPath = pathToken && path.startsWith("/mcp/") ? path.slice(5) : undefined;
    const clHeader = req.headers["content-length"];
    const badCl = clHeader !== undefined && !/^\d+$/.test(clHeader.trim());
    const rawLen = clHeader !== undefined && !badCl ? Number(clHeader) : 0;
    const isChunked = clHeader === undefined && req.headers["transfer-encoding"] !== undefined;
    const reserved = isChunked ? MAX_HTTP_BODY_BYTES : rawLen > 0 ? Math.min(rawLen, MAX_HTTP_BODY_BYTES) : 0;
    if (path === "/health") res.writeHead(200, { "content-type": "text/plain" }).end("ok");
    else if (path !== "/mcp" && fromPath === undefined) res.writeHead(404).end();
    else if (onLoopback && (!isLoopbackHost(req.headers.host) || !isLoopbackOrigin(req.headers.origin))) res.writeHead(403, { "content-type": "application/json" }).end(FORBIDDEN_BODY);
    else if (!authOk(req.headers.authorization, fromPath)) res.writeHead(401, { "www-authenticate": "Bearer" }).end();
    else if (badCl) res.writeHead(400).end();
    else if (rawLen > MAX_HTTP_BODY_BYTES) res.writeHead(413).end();
    else if (inFlight >= maxInFlight || (reserved > 0 && inFlightBytes + reserved > MAX_INFLIGHT_BODY_BYTES)) res.writeHead(429, { "retry-after": "1" }).end();
    else {
      inFlight++; inFlightBytes += reserved;
      if (fromPath !== undefined) req.url = "/mcp";
      void mcp(req, res).catch((e) => { console.error(`[verdict-mcp] http: ${(e as Error)?.message ?? e}`); res.destroy(); }).finally(() => { inFlight--; inFlightBytes -= reserved; });
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (e: NodeJS.ErrnoException) => { server.off("listening", onListening); reject(new Error(e.code === "EADDRINUSE" ? `port ${port} on ${host} is already in use; set PORT to a free port` : `cannot listen on ${host}:${port}: ${e.message}`)); };
    const onListening = () => { server.off("error", onError); resolve(); };
    server.once("error", onError);
    server.once("listening", onListening);
    try { server.listen(port, host); } catch (e) { server.off("error", onError); server.off("listening", onListening); reject(e); }
  });
  server.on("error", logError);
  const { port: bound, address: addr } = server.address() as AddressInfo;
  if (onLoopback && addr !== "127.0.0.1" && addr !== "::1" && addr !== "::ffff:127.0.0.1") { server.close(); throw new Error(`HOST ${host} resolved to non-loopback ${addr}; refusing to serve`); }
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) { server.closeAllConnections(); process.exit(1); }
    shuttingDown = true;
    void handler.close().catch(() => {});
    onShutdown?.();
    server.close(() => process.exit(0));
    setTimeout(() => { server.closeAllConnections(); process.exit(0); }, shutdownGraceMs).unref();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  return { server, url: `http://${host.includes(":") ? `[${host}]` : host}:${bound}/mcp` };
}
