import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";

export const MAX_CANDIDATES = 250, MAX_CANDIDATE_CHARS = 2000, MAX_CLASSES = 250, MAX_ITEMS = 64, MAX_ITEM_CHARS = 2000;
export const MAX_CANDIDATES_DECIDE = 6, MAX_REQUIREMENTS = 3, MAX_RERANK_CANDIDATES = 250, MAX_RERANK_TOTAL_CHARS = 100_000;
export const MAX_PROPOSITIONS = 64, MAX_PROPOSITION_CHARS = 2000, MAX_NOUL_TOTAL_CHARS = 150_000, MAX_COMPARE_ASPECTS = 10;
export const MAX_EXTRACT_FIELDS = 32, MAX_EXTRACT_CANDIDATES = 20, MAX_EXTRACT_CANDIDATE_CHARS = 2_000, MAX_EXTRACT_TOTAL_CHARS = 50_000;
export const MAX_AUDIT_RECORDS = 32, MAX_AUDIT_REQUEST_CHARS = 500, MAX_AUDIT_VALUE_CHARS = 2_000, REGEX_TIMEOUT_MS = 1_000;
export const MAX_GATE_CLAIMS = 16, MAX_GATE_EVIDENCE_ITEMS = 16, MAX_GATE_EVIDENCE_CHARS = 200_000, MAX_CLAIM_CHARS = 2_000;
export const MAX_REVIEW_DOC_CHARS = 50_000, MAX_REVIEW_FILES = 16, MAX_REVIEW_FILES_TOTAL_CHARS = 200_000, MAX_REVIEW_FILE_PATH_CHARS = 500;
export const MAX_VERIFY_CLAIMS = 64, MAX_VERIFY_EVIDENCE_ITEMS = 64, MAX_VERIFY_MATRIX = 2_048, MAX_VERIFY_TOTAL_CHARS = 200_000;
export const MAX_SCREEN_CHARS = 200_000, MAX_SCREEN_PURPOSE_CHARS = 2_000, DEFAULT_SUBJECT_AT = 0.5, DEFAULT_COMPOSITE_FLOOR = 0.7;

export const RELATION_TO_VERDICT: Record<string, string> = { supports: "verified", contradicts: "contradicted", says_nothing: "unsupported" };
export const SUBJECT_CRITERIA = { true: "An evidence item reports on exactly what the claim asserts (the same check, run, file, object, or number)", false: "The evidence is silent about it, or reports only on a different check, process, run, or object" };
export const DECIDE_ESCAPE_HATCHES: Record<string, string> = { ask_user: "A consequential user preference or requirement is missing; ask instead of inventing it", investigate: "Gather missing technical or factual evidence before selecting a candidate", none: "None of the supplied candidates fits the known requirements" };
export const COMPARE_RELATIONS: Record<string, string> = { same_fact: "Both passages state the same underlying fact or claim", contradicts: "The passages state opposing facts about the same subject", different_facts: "The passages discuss different subjects or make non-overlapping claims" };
export const ASPECT_RELATIONS: Record<string, string> = { same_fact: "Both passages make comparable assertions about this aspect and they agree", contradicts: "Both passages address this aspect and their assertions conflict", different_facts: "The passages do not both make a comparable assertion about this aspect: at least one does not address it, or their mentions do not overlap" };
export const REVIEW_WEIGHTS = { correctness: 0.4, spec_match: 0.3, test_gap: 0.15, blast_radius: 0.15 } as const;
export const VERIFY_CLAIM_CRITERIA: Record<string, string> = { verified: "The evidence clearly supports the claim", contradicted: "The evidence contradicts the claim", unsupported: "The evidence neither supports nor contradicts the claim" };

export type Identifiable = { id?: string; [key: string]: unknown };
export type PolicyAction = "auto" | "review" | "escalate";
export type ClaimVerdict = "verified" | "contradicted" | "unsupported";
export type ReviewEvidenceInput = string | { id?: string; text: string } | Array<{ id?: string; text: string }>;
export interface RegexResult { candidates: string[]; truncated: boolean; tooLong: number; error: string | null }
export interface RegexSpec { pattern: string; flags: string }

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const sanitizeId = (id: string): string => id.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64).replace(/^_+|_+$/g, "");
export const truncate = (text: string, maxChars: number): string => (text.length <= maxChars ? text : `${text.slice(0, maxChars)} […truncated]`);
export const verifyAction = (confidence: number, autoAccept: number): "auto" | "review" => (Number.isFinite(confidence) && confidence >= autoAccept ? "auto" : "review");
export const existsVerdict = (exists: number, found = 0.7, absent = 0.35): string => (exists >= found ? "answered" : exists < absent ? "absent" : "partial");
export const classificationDecision = (top: number, margin: number, autoAccept: number, minMargin: number): "auto" | "review" => (Number.isFinite(top) && Number.isFinite(margin) && top >= autoAccept && margin >= minMargin ? "auto" : "review");
export const requireCompleteContext = (action: PolicyAction, truncated: boolean): PolicyAction => (truncated && action === "auto" ? "review" : action);
export const worstAction = (actions: PolicyAction[]): PolicyAction => (actions.includes("escalate") ? "escalate" : actions.includes("review") ? "review" : "auto");
export const hasNonEmptyEvidence = (items: Array<{ id: string; text: string }>): boolean => items.some((i) => i.text.trim().length > 0);
export const contradictsRecommendation = (checks: Array<{ candidate: string; requirement: number; answer: string }>, rec: string): number[] => checks.filter((c) => c.candidate === rec && c.answer === "contradicted").map((c) => c.requirement);
export const rerankByScore = <T extends object>(candidates: T[], scores: number[]): Array<T & { relevance: number }> => candidates.map((c, i) => ({ ...c, relevance: scores[i] ?? 0 })).sort((a, b) => b.relevance - a.relevance);
export const normalizeEvidence = (raw: ReviewEvidenceInput): Array<{ id: string; text: string }> => ensureUniqueIds(typeof raw === "string" ? [{ id: "evidence", text: raw }] : Array.isArray(raw) ? raw : [raw], "evidence").items;

export function ensureUniqueIds<T extends Identifiable>(items: T[], fallbackPrefix: string): { items: Array<T & { id: string }>; renamed: Map<string, string> } {
  const used = new Set<string>(), renamed = new Map<string, string>();
  const out = items.map((item, i) => {
    const raw = item.id ?? "", base = sanitizeId(raw) || `${fallbackPrefix}${i}`;
    let id = base;
    for (let n = 1; used.has(id); n++) id = `${base}_${n}`;
    used.add(id);
    if (raw && raw !== id) renamed.set(raw, id);
    return { ...item, id } as T & { id: string };
  });
  return { items: out, renamed };
}

export function screenRecommendation({ injection, relevance, substance, blockAt, reviewAt }: { injection: number; relevance?: number; substance?: number; blockAt: number; reviewAt: number }): { action: "pass" | "review" | "block" | "skip"; reason: string } {
  if (!Number.isFinite(injection)) return { action: "review", reason: "non-finite injection probability" };
  if (injection >= blockAt) return { action: "block", reason: `injection probability ${injection.toFixed(2)} >= block threshold ${blockAt}` };
  if (injection >= reviewAt) return { action: "review", reason: `injection probability ${injection.toFixed(2)} >= review threshold ${reviewAt}` };
  if (substance !== undefined && (!Number.isFinite(substance) || substance < 0.3)) return { action: "skip", reason: `little substantive content (substance ${Number.isFinite(substance) ? substance.toFixed(2) : "invalid"})` };
  if (relevance !== undefined && (!Number.isFinite(relevance) || relevance < 0.3)) return { action: "skip", reason: `not relevant to the stated purpose (relevance ${Number.isFinite(relevance) ? relevance.toFixed(2) : "invalid"})` };
  return { action: "pass", reason: "no signals above thresholds" };
}

export function rankCandidates<T extends { id: string }>(candidates: T[], probabilities: Record<string, number>): Array<T & { probability: number }> {
  return candidates
    .map((candidate, index) => {
      const raw = Object.hasOwn(probabilities, candidate.id) ? probabilities[candidate.id] : 0;
      return { candidate: { ...candidate, probability: typeof raw === "number" && Number.isFinite(raw) ? raw : 0 }, index };
    })
    .sort((a, b) => b.candidate.probability - a.candidate.probability || a.index - b.index)
    .map(({ candidate }) => candidate);
}

export function choiceMargin(probabilities: Record<string, number> | undefined | null, chosen: string): number {
  if (!probabilities || !Object.hasOwn(probabilities, chosen) || typeof probabilities[chosen] !== "number" || !Number.isFinite(probabilities[chosen])) return 0;
  let bestOther = Number.NEGATIVE_INFINITY;
  for (const k in probabilities) {
    if (k === chosen || !Object.hasOwn(probabilities, k)) continue;
    const v = probabilities[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return 0;
    if (v > bestOther) bestOther = v;
  }
  return bestOther === Number.NEGATIVE_INFINITY ? 0 : probabilities[chosen] - bestOther;
}

export function marginOf(probabilities: Record<string, number> | undefined | null): number {
  if (!probabilities) return 0;
  let first = Number.NEGATIVE_INFINITY, second = Number.NEGATIVE_INFINITY, count = 0;
  for (const k in probabilities) {
    if (!Object.hasOwn(probabilities, k)) continue;
    const v = probabilities[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return 0;
    count++;
    if (v >= first) { second = first; first = v; } else if (v > second) second = v;
  }
  return count >= 2 ? first - second : 0;
}

export function validatePolicyThresholds(autoAccept: number, reviewAt: number): void {
  if (!Number.isFinite(autoAccept) || !Number.isFinite(reviewAt) || autoAccept < 0 || autoAccept > 1 || reviewAt < 0 || reviewAt > 1 || reviewAt > autoAccept) {
    throw new Error("Thresholds must satisfy 0 <= review_at <= auto_accept <= 1.");
  }
}

export function resolvePolicyThresholds(autoAccept = 0.8, reviewAt?: number): { autoAccept: number; reviewAt: number } {
  const resolved = reviewAt ?? Math.min(0.5, autoAccept);
  validatePolicyThresholds(autoAccept, resolved);
  return { autoAccept, reviewAt: resolved };
}

export function reviewComposite(s: { correctness: number; specMatch: number; testGap: number; blastRadius: number }): number {
  const c = (v: number, fb: number) => Math.min(2, Math.max(0, Number.isFinite(v) ? v : fb)) / 2;
  return REVIEW_WEIGHTS.correctness * c(s.correctness, 0) + REVIEW_WEIGHTS.spec_match * c(s.specMatch, 0) + REVIEW_WEIGHTS.test_gap * (1 - c(s.testGap, 2)) + REVIEW_WEIGHTS.blast_radius * (1 - c(s.blastRadius, 2));
}

export function reviewAction(i: { composite: number; safeToApply: number; minConfidence: number | null; autoAccept: number; reviewAt: number; compositeFloor: number }): PolicyAction {
  if (i.minConfidence === null || !Number.isFinite(i.minConfidence) || !Number.isFinite(i.safeToApply) || !Number.isFinite(i.composite) || i.minConfidence < i.reviewAt || i.safeToApply < i.reviewAt) return "escalate";
  return i.safeToApply >= i.autoAccept && i.composite >= i.compositeFloor && i.minConfidence >= i.autoAccept ? "auto" : "review";
}

export function claimAction(verdict: ClaimVerdict, confidence: number | null, autoAccept: number, reviewAt: number): PolicyAction {
  if (confidence === null || !Number.isFinite(confidence) || confidence < reviewAt) return "escalate";
  if (verdict === "contradicted" && confidence >= autoAccept) return "escalate";
  return verdict === "verified" && confidence >= autoAccept ? "auto" : "review";
}

const REGEX_WORKER_SOURCE = `
import { parentPort } from "node:worker_threads";
parentPort.on("message", ({ id, document, specs, maxCandidates, maxCandidateChars, progress }) => {
  const results = [];
  for (let i = 0; i < specs.length; i++) {
    Atomics.store(progress, 0, i);
    try {
      const re = new RegExp(specs[i].pattern, specs[i].flags), seen = new Set(), candidates = [];
      let truncated = false, tooLong = 0;
      for (const m of document.matchAll(re)) {
        const v = m[0];
        if (!v.length || seen.has(v)) continue;
        seen.add(v);
        if (v.length > maxCandidateChars) { tooLong++; continue; }
        if (candidates.length >= maxCandidates) { truncated = true; break; }
        candidates.push(v);
      }
      results.push({ candidates, truncated, tooLong, error: null });
    } catch (e) { results.push({ candidates: [], truncated: false, tooLong: 0, error: String(e?.message ?? e) }); }
  }
  Atomics.store(progress, 0, specs.length);
  parentPort.postMessage({ id, results });
});
`;

const MAX_REGEX_WORKERS = Math.min(4, Math.max(1, availableParallelism()));
const errResult = (error: string): RegexResult => ({ candidates: [], truncated: false, tooLong: 0, error });
interface PoolSlot { worker: Worker; busy: boolean; idleTimer?: ReturnType<typeof setTimeout> }
const pool: PoolSlot[] = [], waiters: Array<(slot: PoolSlot) => void> = [];
let nextJobId = 1;

function dropSlot(slot: PoolSlot): void {
  if (slot.idleTimer) clearTimeout(slot.idleTimer);
  const idx = pool.indexOf(slot);
  if (idx >= 0) pool.splice(idx, 1);
  void slot.worker.terminate();
}

function acquireSlot(): Promise<PoolSlot> {
  const free = pool.find((s) => !s.busy);
  if (free) { free.busy = true; if (free.idleTimer) { clearTimeout(free.idleTimer); free.idleTimer = undefined; } return Promise.resolve(free); }
  if (pool.length < MAX_REGEX_WORKERS) {
    const worker = new Worker(REGEX_WORKER_SOURCE, { eval: true });
    worker.unref();
    const slot: PoolSlot = { worker, busy: true };
    pool.push(slot);
    return Promise.resolve(slot);
  }
  return new Promise((r) => waiters.push(r));
}

function releaseSlot(slot: PoolSlot, healthy: boolean): void {
  if (!healthy) { dropSlot(slot); const next = waiters.shift(); if (next) void acquireSlot().then(next); return; }
  const next = waiters.shift();
  if (next) { next(slot); return; }
  slot.busy = false;
  slot.worker.unref();
  slot.idleTimer = setTimeout(() => { if (!slot.busy) dropSlot(slot); }, 60_000);
  slot.idleTimer.unref();
}

export function closeRegexWorkers(onlyIdle = false): void { for (const slot of [...pool]) if (!onlyIdle || !slot.busy) dropSlot(slot); }

async function runOnWorker(document: string, specs: RegexSpec[], signal?: AbortSignal, timeoutMs = REGEX_TIMEOUT_MS): Promise<{ results?: RegexResult[]; timedOutAt?: number; aborted?: boolean; error?: string }> {
  if (signal?.aborted) return { aborted: true };
  const slot = await acquireSlot();
  if (signal?.aborted) { releaseSlot(slot, true); return { aborted: true }; }
  const jobId = nextJobId++, progress = new Int32Array(new SharedArrayBuffer(4));
  Atomics.store(progress, 0, -1);
  return new Promise((resolve) => {
    let settled = false, lastIdx = -1, lastChange = performance.now();
    slot.worker.ref();
    const finish = (outcome: { results?: RegexResult[]; timedOutAt?: number; aborted?: boolean; error?: string }, healthy: boolean) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      signal?.removeEventListener("abort", onAbort);
      slot.worker.off("message", onMessage).off("error", onError).off("exit", onExit);
      releaseSlot(slot, healthy);
      resolve(outcome);
    };
    const onMessage = (msg: { id: number; results: RegexResult[] }) => { if (msg.id === jobId) finish({ results: msg.results }, true); };
    const onError = (err: Error) => finish({ error: err.message }, false);
    const onExit = () => finish({ error: "regex worker exited unexpectedly" }, false);
    const onAbort = () => finish({ aborted: true }, false);
    const timer = setInterval(() => {
      const cur = Atomics.load(progress, 0), now = performance.now();
      if (cur !== lastIdx) { lastIdx = cur; lastChange = now; return; }
      if (now - lastChange >= timeoutMs) finish({ timedOutAt: Math.max(0, cur) }, false);
    }, Math.min(100, Math.max(10, Math.floor(timeoutMs / 4))));
    signal?.addEventListener("abort", onAbort, { once: true });
    slot.worker.on("message", onMessage).on("error", onError).on("exit", onExit);
    slot.worker.postMessage({ id: jobId, document, specs, maxCandidates: MAX_EXTRACT_CANDIDATES, maxCandidateChars: MAX_EXTRACT_CANDIDATE_CHARS, progress });
  });
}

async function runBatchSlice(document: string, unique: readonly RegexSpec[], indices: number[], out: RegexResult[], signal?: AbortSignal, timeoutMs = REGEX_TIMEOUT_MS): Promise<void> {
  let pending = indices;
  while (pending.length > 0) {
    if (signal?.aborted) { for (const i of pending) out[i] = errResult("request aborted"); return; }
    const outcome = await runOnWorker(document, pending.map((i) => unique[i]), signal, timeoutMs);
    if (outcome.aborted) { for (const i of pending) out[i] = errResult("request aborted"); return; }
    if (outcome.results) { for (let k = 0; k < pending.length; k++) out[pending[k]] = outcome.results[k]; return; }
    if (outcome.timedOutAt !== undefined) {
      const bad = Math.min(outcome.timedOutAt, pending.length - 1);
      out[pending[bad]] = errResult(`regex timed out after ${timeoutMs}ms; simplify the pattern`);
      pending = pending.filter((_, k) => k !== bad);
      continue;
    }
    for (const i of pending) out[i] = errResult(outcome.error ?? "regex worker failed");
    return;
  }
}

export async function runRegexBatch(document: string, specs: readonly RegexSpec[], signal?: AbortSignal, timeoutMs = REGEX_TIMEOUT_MS): Promise<RegexResult[]> {
  if (!specs.length) return [];
  if (signal?.aborted) return specs.map(() => errResult("request aborted"));
  const unique: RegexSpec[] = [], keyToIdx = new Map<string, number>(), mapping: number[] = [];
  for (const spec of specs) {
    const key = `${spec.flags.length}:${spec.flags}:${spec.pattern}`;
    let idx = keyToIdx.get(key);
    if (idx === undefined) { idx = unique.length; keyToIdx.set(key, idx); unique.push(spec); }
    mapping.push(idx);
  }
  const uniqueResults = new Array<RegexResult>(unique.length), allIndices = unique.map((_, i) => i);
  const shards = unique.length >= 8 && document.length >= 8_000 && MAX_REGEX_WORKERS > 1 ? Math.min(MAX_REGEX_WORKERS, Math.ceil(unique.length / 4)) : 1;
  const size = Math.ceil(allIndices.length / shards), jobs: Promise<void>[] = [];
  for (let s = 0; s < allIndices.length; s += size) jobs.push(runBatchSlice(document, unique, allIndices.slice(s, s + size), uniqueResults, signal, timeoutMs));
  await Promise.all(jobs);
  return mapping.map((idx) => ({ ...uniqueResults[idx], candidates: [...uniqueResults[idx].candidates] }));
}

export const runRegex = async (document: string, pattern: string, flags: string, signal?: AbortSignal): Promise<RegexResult> =>
  (await runRegexBatch(document, [{ pattern, flags }], signal))[0];
