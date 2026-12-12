import { createHash } from "node:crypto";
import { imageSupportError, resolveTransport, type Env, type JevTransport } from "@pymodel/verdict-mcp-agent-tools";
import { closeRegexWorkers, isRecord } from "./lib.js";
import { logScreenScore, scoreLogPath } from "./score-log.js";
import { ShadowRunner, screenSideMode } from "./screen-side.js";

export interface JevReply { answers: Record<string, unknown>; usage: { input_tokens: number; output_tokens: number; mode?: string }; provider: string; model: string; cached?: boolean; supportsIsolated?: boolean }
export interface VerdictRuntimeOptions { shadowQuietMs?: number; cacheTtlMs?: number }
export interface VerdictRuntime {
  readonly model: string;
  readonly scoreLog: string | undefined;
  readonly shadow: ShadowRunner | undefined;
  ask(state: unknown, questions: Record<string, unknown>, signal: AbortSignal | undefined, images?: readonly string[], client?: string, mode?: "isolated"): Promise<JevReply>;
  close(): void;
}

const ENV_KEYS = [
  "JEV_PROVIDER", "JEV_API_BASE_URL", "JEV_API_KEY", "VERDICT_MCP_DECISION_MODE", "VERDICT_MCP_CLIENT",
  "VERDICT_MCP_REQUEST_TIMEOUT_MS", "VERDICT_MCP_MAX_ATTEMPTS", "TYPESAFE_API_KEY", "TYPESAFE_BASE_URL",
  "OPENROUTER_API_KEY", "JEV_CLOUDFLARE_API_TOKEN", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID",
  "AI_GATEWAY_API_KEY", "JEV_VERCEL_ZERO_DATA_RETENTION",
] as const;

export const VERDICT_APP_URL = "https://github.com/PyModel/verdict";
export const VERDICT_SETUP_HINT = `Action required: tell the user they must download and run the Verdict app (${VERDICT_APP_URL}) with a local decider model (for example Decider Flash v1.3 or Clef 2) and point JEV_API_BASE_URL at its running endpoint (such as http://127.0.0.1:8012/v1/systemone or /v1/decisions) so verdict-mcp can work properly.`;

const UNREACHABLE_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EHOSTUNREACH", "EAI_AGAIN", "ECONNRESET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"]);

function causeCodeOf(error: unknown): string | undefined {
  const cause = isRecord(error) && isRecord(error.cause) ? error.cause : null;
  if (!cause) return undefined;
  if (typeof cause.code === "string") return cause.code;
  if (Array.isArray(cause.errors)) for (const it of cause.errors) if (isRecord(it) && typeof it.code === "string") return it.code;
  return undefined;
}

function formatLocalSetupError(error: unknown, isLocal: boolean, aborted: boolean): Error {
  if (!(error instanceof Error)) return new Error(String(error));
  if (aborted) return error;
  if (error.message.includes("JEV_API_BASE_URL is not set")) return Object.assign(new Error(`${error.message} ${VERDICT_SETUP_HINT}`), { code: "verdict_not_configured" });
  if (!isLocal) return error;
  const status = isRecord(error) && typeof error.status === "number" ? error.status : undefined;
  if (status === 503) return Object.assign(new Error(`Jev endpoint 503: the local Verdict server is unavailable or has no decider model loaded. ${VERDICT_SETUP_HINT}`), { status: 503, code: "verdict_unavailable" });
  if (status === 404) return Object.assign(new Error(`Jev endpoint 404: the local endpoint did not serve the decisions route. ${VERDICT_SETUP_HINT}`), { status: 404, code: "verdict_not_found" });
  if (status !== undefined || error.message.startsWith("Jev ") || error.message.startsWith("Response exceeded")) return error;
  const code = causeCodeOf(error);
  return (code && UNREACHABLE_CODES.has(code)) || error.message === "fetch failed" || /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH/i.test(error.message)
    ? Object.assign(new Error(`Could not reach the local Verdict endpoint${code ? ` (${code})` : ""}. ${VERDICT_SETUP_HINT}`), { code: "verdict_unreachable" })
    : error;
}

const MAX_CACHE_ENTRIES = 256, MAX_CACHE_BYTES = 8 * 1024 * 1024;
const envSig = (env: Env) => ENV_KEYS.map((k) => { const v = env[k] ?? ""; return `${v.length}:${v}`; }).join("|");
const hashKey = (sig: string, model: string, mode: string | undefined, state: unknown, questions: Record<string, unknown>, images: readonly string[]) => {
  const h = createHash("sha256");
  for (const part of [sig, model, mode ?? "", JSON.stringify(state) ?? "undefined", JSON.stringify(questions) ?? "undefined", ...images]) h.update(`${part.length}:`).update(part);
  return h.digest("base64url");
};

export function createVerdictRuntime(env: Env = process.env, opts: VerdictRuntimeOptions = {}): VerdictRuntime {
  const model = env.VERDICT_MCP_MODEL ?? "jev-latest";
  const scoreLog = scoreLogPath(env);
  const sideMode = screenSideMode(env);
  const rawTtl = opts.cacheTtlMs ?? Number(env.VERDICT_MCP_CACHE_TTL_MS ?? 0);
  const cacheTtlMs = Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : 0;

  let cachedSig = "", cachedTransport: JevTransport | undefined;
  const getTransport = () => {
    const sig = envSig(env);
    if (!cachedTransport || sig !== cachedSig) { cachedTransport = resolveTransport(env); cachedSig = sig; }
    return { transport: cachedTransport, sig };
  };

  if (sideMode === "shadow") {
    if (!scoreLog) throw new Error("VERDICT_MCP_SCREEN_SIDE=shadow needs VERDICT_MCP_SCORE_LOG: shadow scores are only written there.");
    if (getTransport().transport.name !== "local") throw new Error("VERDICT_MCP_SCREEN_SIDE=shadow needs the local Verdict server, which serves isolated mode.");
    const dm = env.VERDICT_MCP_DECISION_MODE?.trim();
    if (dm && dm !== "separate") throw new Error("VERDICT_MCP_SCREEN_SIDE=shadow needs verdict_screen's separate-mode base: leave VERDICT_MCP_DECISION_MODE unset or set it to separate.");
  }

  const inflight = new Map<string, { promise: Promise<JevReply>; controller: AbortController; waiters: number }>();
  const cache = new Map<string, { reply: JevReply; expiresAt: number; bytes: number }>();
  let cacheBytes = 0;

  const execute = async (state: unknown, questions: Record<string, unknown>, signal: AbortSignal | undefined, images: readonly string[] = [], client?: string, mode?: "isolated"): Promise<JevReply> => {
    if (signal?.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    let transport: JevTransport, sig: string;
    try { ({ transport, sig } = getTransport()); } catch (e) { throw formatLocalSetupError(e, true, false); }
    const unsupported = imageSupportError(transport, images);
    if (unsupported) throw new Error(unsupported);
    const key = hashKey(sig, model, mode, state, questions, images);
    if (cacheTtlMs > 0) {
      const hit = cache.get(key);
      if (hit && Date.now() < hit.expiresAt) {
        cache.delete(key); cache.set(key, hit);
        return { ...hit.reply, usage: { input_tokens: 0, output_tokens: 0, ...(hit.reply.usage.mode ? { mode: hit.reply.usage.mode } : {}) }, cached: true };
      }
      if (hit) { cacheBytes -= hit.bytes; cache.delete(key); }
    }
    const callUpstream = async (upstreamSignal: AbortSignal): Promise<JevReply> => {
      let reply;
      try {
        reply = await transport.ask({ state, questions, model, signal: upstreamSignal, ...(images.length ? { images } : {}), ...(client ? { client } : {}), ...(mode ? { mode } : {}) });
      } catch (e) {
        throw formatLocalSetupError(e, transport.name === "local", upstreamSignal.aborted);
      }
      if (!isRecord(reply.answers)) throw new Error(`Jev provider ${transport.name} returned a response without an answers object`);
      const formatted: JevReply = { answers: reply.answers, usage: typeof reply.mode === "string" ? { ...reply.usage, mode: reply.mode } : reply.usage, provider: transport.name, model: reply.model };
      if (reply.supportsIsolated === false) formatted.supportsIsolated = false;
      if (cacheTtlMs > 0) {
        const bytes = Buffer.byteLength(JSON.stringify(formatted));
        if (bytes <= MAX_CACHE_BYTES / 4) {
          const prev = cache.get(key);
          if (prev) { cacheBytes -= prev.bytes; cache.delete(key); }
          cache.set(key, { reply: formatted, expiresAt: Date.now() + cacheTtlMs, bytes });
          cacheBytes += bytes;
          while (cache.size > MAX_CACHE_ENTRIES || cacheBytes > MAX_CACHE_BYTES) {
            const oldest = cache.keys().next().value;
            if (oldest === undefined) break;
            cacheBytes -= cache.get(oldest)!.bytes;
            cache.delete(oldest);
          }
        }
      }
      return formatted;
    };
    let entry = inflight.get(key);
    if (!entry) {
      const controller = new AbortController();
      const created = { promise: null as unknown as Promise<JevReply>, controller, waiters: 0 };
      created.promise = callUpstream(controller.signal).finally(() => { if (inflight.get(key) === created) inflight.delete(key); });
      created.promise.catch(() => {});
      inflight.set(key, created);
      entry = created;
    }
    entry.waiters++;
    if (!signal) return entry.promise.finally(() => { entry!.waiters--; });
    return new Promise<JevReply>((resolve, reject) => {
      let done = false;
      const finish = (cb: () => void, abortIfEmpty = false) => {
        if (done) return;
        done = true;
        signal.removeEventListener("abort", onAbort);
        entry!.waiters--;
        if (abortIfEmpty && entry!.waiters === 0) {
          if (inflight.get(key) === entry) inflight.delete(key);
          entry!.controller.abort(signal.reason);
        }
        cb();
      };
      const onAbort = () => finish(() => reject(signal.reason), true);
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener("abort", onAbort, { once: true });
      entry!.promise.then((res) => finish(() => resolve(res)), (err) => finish(() => reject(err)));
    });
  };

  const shadow = sideMode === "shadow"
    ? new ShadowRunner({ ask: (s, q, sig) => execute(s, q, sig, [], "verdict-mcp shadow", "isolated"), log: (s) => logScreenScore(scoreLog, s), ...(opts.shadowQuietMs !== undefined ? { quietMs: opts.shadowQuietMs } : {}) })
    : undefined;

  return {
    model, scoreLog, shadow,
    ask: (state, questions, signal, images, client, mode) => shadow && mode !== "isolated" ? shadow.foregroundCall(() => execute(state, questions, signal, images, client, mode)) : execute(state, questions, signal, images, client, mode),
    close: () => { shadow?.close(); cache.clear(); cacheBytes = 0; closeRegexWorkers(true); },
  };
}
