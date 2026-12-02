import type { BuiltinDriver } from "../types.js";
import { isRetryableStatus } from "./retry.js";
import { inputTooLargeMessage, readInputTooLarge } from "../answers.js";

const BASE_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 4_000;
const MAX_RESPONSE_BYTES = 1_000_000;
const MAX_CLIENT_CHARS = 64;
export const IMAGES_UNSUPPORTED =
  "The Jev endpoint has no image support. Start Verdict with the vision projector (mmproj) installed, or send text only.";

const positiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

function decisionMode(value: string | undefined): "separate" | "isolated" | undefined {
  const mode = value?.trim();
  if (!mode) return undefined;
  if (mode === "separate" || mode === "isolated") return mode;
  throw new Error("VERDICT_MCP_DECISION_MODE must be unset, empty, separate, or isolated.");
}

function clientName(value: string | undefined): string | undefined {
  const cleaned = value?.replace(/[^ -~]/g, "").replace(/ +/g, " ").trim().slice(0, MAX_CLIENT_CHARS).trim();
  return cleaned || undefined;
}

interface Deadline {
  signal: AbortSignal;
  timedOut: () => boolean;
  dispose: () => void;
}

function deadlineSignal(signal: AbortSignal, timeoutMs: number): Deadline {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const relay = () => controller.abort(signal.reason);
  if (signal.aborted) relay();
  else signal.addEventListener("abort", relay, { once: true });
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", relay);
    },
  };
}

function retryDelayMs(attempt: number): number {
  const exp = Math.min(BASE_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
  return exp * (0.5 + Math.random() * 0.5);
}

function backoffDelay(attempt: number, deadline: Deadline, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, retryDelayMs(attempt));
    const onAbort = () => {
      cleanup();
      reject(
        deadline.timedOut()
          ? new Error(`Jev request exceeded the ${timeoutMs}ms deadline.`)
          : deadline.signal.reason,
      );
    };
    const cleanup = () => {
      clearTimeout(timer);
      deadline.signal.removeEventListener("abort", onAbort);
    };
    if (deadline.signal.aborted) onAbort();
    else deadline.signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function readBodyBounded(response: Response, deadline: Deadline, timeoutMs: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  let onAbort!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () =>
      reject(
        deadline.timedOut()
          ? new Error(`Jev request exceeded the ${timeoutMs}ms deadline while reading the response.`)
          : deadline.signal.reason,
      );
  });
  aborted.catch(() => {});
  deadline.signal.addEventListener("abort", onAbort, { once: true });
  try {
    if (deadline.signal.aborted) onAbort();
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        throw new Error(`Response exceeded ${MAX_RESPONSE_BYTES} bytes after reading ${total}; aborting the read.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (deadline.signal.aborted) {
      throw deadline.timedOut()
        ? new Error(`Jev request exceeded the ${timeoutMs}ms deadline while reading the response.`)
        : deadline.signal.reason;
    }
    throw error;
  } finally {
    deadline.signal.removeEventListener("abort", onAbort);
    await reader.cancel().catch(() => {});
    try {
      reader.releaseLock();
    } catch {
    }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function inputTooLargeError(body: unknown): Error | null {
  const tooLarge = readInputTooLarge(body);
  return tooLarge ? Object.assign(new Error(inputTooLargeMessage(tooLarge)), { code: "input_too_large" }) : null;
}

async function fetchWithResilience(
  url: string,
  init: RequestInit,
  deadline: Deadline,
  timeoutMs: number,
  maxAttempts: number,
): Promise<{ response: Response; bodyText: string }> {
  for (let attempt = 1; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: deadline.signal });
    } catch (error) {
      if (deadline.timedOut()) {
        throw new Error(`Jev request exceeded the ${timeoutMs}ms deadline.`);
      }
      throw error;
    }
    const retryable = isRetryableStatus(response.status) && attempt < maxAttempts;
    let bodyText: string;
    try {
      bodyText = await readBodyBounded(response, deadline, timeoutMs);
    } catch (error) {
      if (!retryable || deadline.signal.aborted) throw error;
      await backoffDelay(attempt, deadline, timeoutMs);
      continue;
    }
    const deterministic = inputTooLargeError(parsed(bodyText));
    if (deterministic) throw Object.assign(deterministic, { status: response.status });
    if (retryable) {
      await backoffDelay(attempt, deadline, timeoutMs);
      continue;
    }
    return { response, bodyText };
  }
}

function assertEndpoint(env: Record<string, string | undefined>): string {
  const raw = env.JEV_API_BASE_URL?.trim();
  if (!raw) {
    throw new Error("JEV_API_BASE_URL is not set; point it at your local Jev-compatible endpoint.");
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("JEV_API_BASE_URL must be an absolute http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("JEV_API_BASE_URL must be an absolute http(s) URL.");
  }
  return raw;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export const local: BuiltinDriver = {
  name: "local",
  isConfigured: (env) => Boolean(env.JEV_API_BASE_URL?.trim()),
  assertConfigured(env) {
    assertEndpoint(env);
    decisionMode(env.VERDICT_MCP_DECISION_MODE);
  },
  create(env) {
    const url = assertEndpoint(env);
    const key = env.JEV_API_KEY;
    const mode = decisionMode(env.VERDICT_MCP_DECISION_MODE);
    const clientOverride = clientName(env.VERDICT_MCP_CLIENT);
    const timeoutMs = positiveInt(env.VERDICT_MCP_REQUEST_TIMEOUT_MS, 600_000);
    const maxAttempts = Math.min(6, Math.max(1, positiveInt(env.VERDICT_MCP_MAX_ATTEMPTS, 3)));
    return {
      name: "local",
      supportsImages: true,
      async ask({ state, questions, model, signal, images, client, mode: requestMode }) {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (key) headers.Authorization = `Bearer ${key}`;
        const caller = clientOverride ?? clientName(client);
        if (caller) headers["X-Verdict-Client"] = caller;
        const deadline = deadlineSignal(signal, timeoutMs);
        try {
          const { response, bodyText } = await fetchWithResilience(url, {
            method: "POST",
            headers,
            body: JSON.stringify({ model, state, questions, ...(images?.length ? { images } : {}), ...((requestMode ?? mode) ? { mode: requestMode ?? mode } : {}) }),
          }, deadline, timeoutMs, maxAttempts);
          if (response.status === 501 && images?.length) {
            throw Object.assign(new Error(IMAGES_UNSUPPORTED), { status: 501, code: "images_unsupported" });
          }
          if (!response.ok) {
            throw Object.assign(new Error(`Jev endpoint ${response.status}`), { status: response.status });
          }
          let body: unknown;
          try {
            body = JSON.parse(bodyText);
          } catch {
            body = null;
          }
          const invalid = (why: string) => new Error(`Jev endpoint returned an invalid response: ${why}`);
          if (!record(body)) throw invalid("expected a JSON object.");
          if (!record(body.answers)) throw invalid("expected an answers object.");
          let inputTokens = 0;
          let outputTokens = 0;
          if (body.usage !== undefined && body.usage !== null) {
            const tokenCount = (value: unknown): value is number =>
              typeof value === "number" && Number.isFinite(value) && value >= 0;
            if (!record(body.usage) || !tokenCount(body.usage.input_tokens) || !tokenCount(body.usage.output_tokens)) {
              throw invalid("usage must report finite non-negative input_tokens and output_tokens.");
            }
            inputTokens = body.usage.input_tokens;
            outputTokens = body.usage.output_tokens;
          }
          if (body.model !== undefined && body.model !== null && typeof body.model !== "string") {
            throw invalid("model must be absent or a string.");
          }
          if (body.mode !== undefined && body.mode !== null && typeof body.mode !== "string") {
            throw invalid("mode must be absent or a string.");
          }
          return {
            answers: body.answers,
            usage: { input_tokens: inputTokens, output_tokens: outputTokens },
            model: typeof body.model === "string" ? body.model : model,
            ...(typeof body.mode === "string" ? { mode: body.mode } : {}),
          };
        } finally {
          deadline.dispose();
        }
      },
    };
  },
};
