import { isRetryableStatus } from "./retry.js";

export const MAX_RESPONSE_BYTES = 1_000_000;
const DECODER = new TextDecoder();

export const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
export const parseJsonSafe = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

export interface Deadline { signal: AbortSignal; timedOut: () => boolean; dispose: () => void }

export function createDeadline(signal: AbortSignal | undefined, timeoutMs?: number): Deadline {
  const src = signal ?? new AbortController().signal;
  if (timeoutMs === undefined) return { signal: src, timedOut: () => false, dispose: () => {} };
  const c = new AbortController();
  let expired = false;
  const relay = () => c.abort(src.reason);
  if (src.aborted) { relay(); return { signal: c.signal, timedOut: () => false, dispose: () => {} }; }
  const timer = setTimeout(() => { expired = true; c.abort(); }, timeoutMs);
  src.addEventListener("abort", relay, { once: true });
  return { signal: c.signal, timedOut: () => expired, dispose: () => { clearTimeout(timer); src.removeEventListener("abort", relay); } };
}

export function backoffMs(retryAfter: string | null, attempt: number, baseMs: number, maxMs: number, jitter: "additive" | "half"): number {
  if (retryAfter) {
    const t = retryAfter.trim(), secs = Number(t);
    if (t !== "" && Number.isFinite(secs)) return Math.min(Math.max(secs * 1000, 0), maxMs);
    const at = Date.parse(retryAfter);
    if (!Number.isNaN(at)) return Math.min(Math.max(at - Date.now(), 0), maxMs);
  }
  const exp = Math.min(baseMs * 2 ** (attempt - 1), maxMs);
  return Math.min(Math.max(jitter === "half" ? exp * (0.5 + Math.random() * 0.5) : exp + Math.floor(Math.random() * 100), 0), maxMs);
}

const sleepAbortable = (ms: number, signal: AbortSignal, onErr: () => Error): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal.aborted) { reject(onErr()); return; }
    if (ms <= 0) { resolve(); return; }
    const onAbort = () => { clearTimeout(timer); reject(onErr()); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

export async function readBodyBounded(response: Response, deadline: Deadline, timeoutMs?: number): Promise<{ text: string; byteLength: number }> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", byteLength: 0 };
  const chunks: Uint8Array[] = [];
  let total = 0, done = false, onAbort!: () => void;
  const timeoutErr = () => new Error(`Jev request exceeded the ${timeoutMs}ms deadline while reading the response.`);
  const aborted = new Promise<never>((_, reject) => { onAbort = () => reject(deadline.timedOut() ? timeoutErr() : deadline.signal.reason); });
  aborted.catch(() => {});
  deadline.signal.addEventListener("abort", onAbort, { once: true });
  try {
    if (deadline.signal.aborted) onAbort();
    for (;;) {
      const step = await Promise.race([reader.read(), aborted]);
      if (step.done) { done = true; break; }
      total += step.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) throw new Error(`Response exceeded ${MAX_RESPONSE_BYTES} bytes after reading ${total}; aborting the read.`);
      chunks.push(step.value);
    }
  } catch (error) {
    if (deadline.signal.aborted) throw deadline.timedOut() ? timeoutErr() : deadline.signal.reason;
    throw error;
  } finally {
    deadline.signal.removeEventListener("abort", onAbort);
    if (!done) await reader.cancel().catch(() => {});
    try { reader.releaseLock(); } catch {}
  }
  if (!chunks.length) return { text: "", byteLength: 0 };
  if (chunks.length === 1) return { text: DECODER.decode(chunks[0]), byteLength: total };
  const bytes = new Uint8Array(total);
  for (let i = 0, off = 0; i < chunks.length; off += chunks[i++].byteLength) bytes.set(chunks[i], off);
  return { text: DECODER.decode(bytes), byteLength: total };
}

export interface FetchResilientOptions {
  maxAttempts?: number; baseDelayMs?: number; maxDelayMs?: number; jitter?: "additive" | "half";
  honorRetryAfter?: boolean; timeoutMs?: number; readRetryableBody?: boolean; inspectErrorBody?: (parsed: unknown) => Error | null;
}

export async function fetchBounded(url: string, init: Omit<RequestInit, "signal">, signal: AbortSignal, opts: FetchResilientOptions = {}): Promise<{ response: Response; text: string; byteLength: number }> {
  const maxAttempts = opts.maxAttempts ?? 1, baseMs = opts.baseDelayMs ?? 250, maxMs = opts.maxDelayMs ?? 5_000, jitter = opts.jitter ?? "additive";
  const deadline = createDeadline(signal, opts.timeoutMs);
  const wait = (response: Response, attempt: number) => sleepAbortable(
    backoffMs(opts.honorRetryAfter ? response.headers.get("retry-after") : null, attempt, baseMs, maxMs, jitter),
    deadline.signal,
    () => (deadline.timedOut() ? new Error(`Jev request exceeded the ${opts.timeoutMs}ms deadline.`) : deadline.signal.reason),
  );
  try {
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try { response = await fetch(url, { ...init, signal: deadline.signal }); }
      catch (e) { if (deadline.timedOut()) throw new Error(`Jev request exceeded the ${opts.timeoutMs}ms deadline.`); throw e; }
      const retryable = isRetryableStatus(response.status) && attempt < maxAttempts;
      if (retryable && !opts.readRetryableBody) { void response.body?.cancel().catch(() => {}); await wait(response, attempt); continue; }
      let read: { text: string; byteLength: number };
      try { read = await readBodyBounded(response, deadline, opts.timeoutMs); }
      catch (e) { if (!retryable || deadline.signal.aborted) throw e; await wait(response, attempt); continue; }
      if (!response.ok && opts.inspectErrorBody) {
        const det = opts.inspectErrorBody(parseJsonSafe(read.text));
        if (det) throw Object.assign(det, { status: response.status });
      }
      if (retryable) { await wait(response, attempt); continue; }
      return { response, ...read };
    }
  } finally { deadline.dispose(); }
}

export async function postJson(url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal, netErr: string, opts?: FetchResilientOptions) {
  try { return await fetchBounded(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }, signal, opts); }
  catch { if (signal.aborted) throw signal.reason; throw new Error(netErr); }
}

export function readUsage(usage: unknown, label: string, keys: readonly [string, string] = ["input_tokens", "output_tokens"]): { input_tokens: number; output_tokens: number } {
  if (usage !== undefined && !isRecord(usage)) throw new Error(`${label} invalid usage (response omitted)`);
  const rec = usage as Record<string, unknown> | undefined;
  return {
    input_tokens: rec && Object.hasOwn(rec, keys[0]) ? (rec[keys[0]] as number) : 0,
    output_tokens: rec && Object.hasOwn(rec, keys[1]) ? (rec[keys[1]] as number) : 0,
  };
}
