import type { BuiltinDriver } from "../types.js";
import { isRetryableStatus } from "./retry.js";

// Local Jev endpoint: the primary transport for verdict-mcp. It speaks the
// same {model, state, questions} / {answers, usage, model} contract as the
// hosted providers, so no SDK is involved.

const BASE_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 4_000;
const MAX_RESPONSE_BYTES = 1_000_000;

const positiveInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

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
      // Already released by cancel on some runtimes.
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

async function fetchWithResilience(
  url: string,
  init: RequestInit,
  deadline: Deadline,
  timeoutMs: number,
  maxAttempts: number,
): Promise<Response> {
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
    if (isRetryableStatus(response.status) && attempt < maxAttempts) {
      await response.body?.cancel().catch(() => {});
      await backoffDelay(attempt, deadline, timeoutMs);
      continue;
    }
    return response;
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

