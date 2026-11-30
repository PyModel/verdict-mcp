import type { BuiltinDriver } from "../types.js";
import { isRetryableStatus } from "./retry.js";

const MAX_ATTEMPTS = 3;
// One Retry-After hint never sleeps longer than this between attempts.
const MAX_DELAY_MS = 5_000;

const backoffMs = (retryAfter: string | null, attempt: number): number => {
  // Retry-After as delay-seconds or HTTP-date; a past date means retry now.
  let parsed = false;
  let ms = 0;
  if (retryAfter) {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds)) {
      ms = seconds * 1000;
      parsed = true;
    } else {
      const at = Date.parse(retryAfter);
      if (!Number.isNaN(at)) {
        ms = at - Date.now();
        parsed = true;
      }
    }
  }
  // No usable header: small jittered exponential backoff.
  if (!parsed) ms = 250 * 2 ** (attempt - 1) + Math.floor(Math.random() * 100);
  return Math.min(Math.max(ms, 0), MAX_DELAY_MS);
};

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (ms <= 0 || signal.aborted) {
    if (signal.aborted) reject(signal.reason);
    else resolve();
    return;
  }
  const onAbort = () => {
    clearTimeout(timer);
    reject(signal.reason);
  };
  const timer = setTimeout(() => {
    signal.removeEventListener("abort", onAbort);
    resolve();
  }, ms);
  signal.addEventListener("abort", onAbort, { once: true });
});

