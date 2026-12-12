import type { BuiltinDriver } from "../types.js";
import { inputTooLargeMessage, readInputTooLarge } from "../answers.js";
import { fetchBounded, isRecord, parseJsonSafe } from "./http.js";

export const IMAGES_UNSUPPORTED = "The Jev endpoint has no image support. Start Verdict with the vision projector (mmproj) installed, or send text only.";

const positiveInt = (v: string | undefined, fb: number) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : fb; };
const clientName = (v: string | undefined) => v?.replace(/[^ -~]/g, "").replace(/ +/g, " ").trim().slice(0, 64).trim() || undefined;
const decisionMode = (v: string | undefined): "separate" | "isolated" | undefined => {
  const m = v?.trim();
  if (!m) return undefined;
  if (m === "separate" || m === "isolated") return m;
  throw new Error("VERDICT_MCP_DECISION_MODE must be unset, empty, separate, or isolated.");
};

function assertEndpoint(env: Record<string, string | undefined>): string {
  const raw = env.JEV_API_BASE_URL?.trim();
  if (!raw) throw new Error("JEV_API_BASE_URL is not set; point it at your local Jev-compatible endpoint.");
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error("JEV_API_BASE_URL must be an absolute http(s) URL."); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("JEV_API_BASE_URL must be an absolute http(s) URL.");
  return raw;
}

export const local: BuiltinDriver = {
  name: "local",
  isConfigured: (env) => Boolean(env.JEV_API_BASE_URL?.trim()),
  assertConfigured(env) { assertEndpoint(env); decisionMode(env.VERDICT_MCP_DECISION_MODE); },
  create(env) {
    const url = assertEndpoint(env), key = env.JEV_API_KEY, mode = decisionMode(env.VERDICT_MCP_DECISION_MODE);
    const clientOverride = clientName(env.VERDICT_MCP_CLIENT);
    const timeoutMs = positiveInt(env.VERDICT_MCP_REQUEST_TIMEOUT_MS, 600_000);
    const maxAttempts = Math.min(6, Math.max(1, positiveInt(env.VERDICT_MCP_MAX_ATTEMPTS, 3)));
    return {
      name: "local",
      supportsImages: true,
      async ask({ state, questions, model, signal, images, client, mode: requestMode }) {
        const headers: Record<string, string> = { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) };
        const caller = clientOverride ?? clientName(client);
        if (caller) headers["X-Verdict-Client"] = caller;
        const effectiveMode = requestMode ?? mode;
        const { response, text } = await fetchBounded(url, { method: "POST", headers, body: JSON.stringify({ model, state, questions, ...(images?.length ? { images } : {}), ...(effectiveMode ? { mode: effectiveMode } : {}) }) }, signal, { maxAttempts, baseDelayMs: 500, maxDelayMs: 4_000, jitter: "half", timeoutMs, readRetryableBody: true, inspectErrorBody: (p) => { const tl = readInputTooLarge(p); return tl ? Object.assign(new Error(inputTooLargeMessage(tl)), { code: "input_too_large" }) : null; } });
        if (response.status === 501 && images?.length) throw Object.assign(new Error(IMAGES_UNSUPPORTED), { status: 501, code: "images_unsupported" });
        if (!response.ok) throw Object.assign(new Error(`Jev endpoint ${response.status}`), { status: response.status });
        const body = parseJsonSafe(text);
        const invalid = (why: string) => new Error(`Jev endpoint returned an invalid response: ${why}`);
        if (!isRecord(body)) throw invalid("expected a JSON object.");
        if (!isRecord(body.answers)) throw invalid("expected an answers object.");
        let input_tokens = 0, output_tokens = 0;
        if (body.usage != null) {
          const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
          if (!isRecord(body.usage) || !ok(body.usage.input_tokens) || !ok(body.usage.output_tokens)) throw invalid("usage must report finite non-negative input_tokens and output_tokens.");
          input_tokens = body.usage.input_tokens;
          output_tokens = body.usage.output_tokens;
        }
        if (body.model != null && typeof body.model !== "string") throw invalid("model must be absent or a string.");
        if (body.mode != null && typeof body.mode !== "string") throw invalid("mode must be absent or a string.");
        return {
          answers: body.answers, usage: { input_tokens, output_tokens },
          model: typeof body.model === "string" ? body.model : model, ...(typeof body.mode === "string" ? { mode: body.mode } : {}),
          ...(body.model === "clef-2" && body.mode == null ? { supportsIsolated: false } : {}),
        };
      },
    };
  },
};
