import { Worker } from "node:worker_threads";

export const MAX_CANDIDATES = 250;

export const MAX_CANDIDATE_CHARS = 2000;

export const PROBABILITY_SUM_TOLERANCE = 0.01 + 1e-12;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sanitizeId(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 64) : "";
}

export type Identifiable = { id?: string; [key: string]: unknown };

export function ensureUniqueIds<T extends Identifiable>(
  items: T[],
  fallbackPrefix: string,
): { items: Array<T & { id: string }>; renamed: Map<string, string> } {
  const used = new Set<string>();
  const renamed = new Map<string, string>();
  const out = items.map((item, i) => {
    const raw = item.id ?? "";
    const base = sanitizeId(raw) || `${fallbackPrefix}${i}`;
    let id = base;
    let n = 1;
    while (used.has(id)) {
      id = `${base}_${n++}`;
    }
    used.add(id);
    if (raw && raw !== id) renamed.set(raw, id);
    return { ...item, id } as T & { id: string };
  });
  return { items: out, renamed };
}

export function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + " […truncated]";
}

export const RELATION_TO_VERDICT: Record<string, string> = {
  supports: "verified",
  contradicts: "contradicted",
  says_nothing: "unsupported",
};

export const DEFAULT_SUBJECT_AT = 0.5;
export const SUBJECT_CRITERIA = {
  true: "An evidence item reports on exactly what the claim asserts (the same check, run, file, object, or number)",
  false: "The evidence is silent about it, or reports only on a different check, process, run, or object",
};

export function verifyAction(confidence: number, autoAccept: number): "auto" | "review" {
  return confidence >= autoAccept ? "auto" : "review";
}

export function screenRecommendation(input: {
  injection: number;
  relevance?: number;
  substance?: number;
  blockAt: number;
  reviewAt: number;
}): { action: "pass" | "review" | "block" | "skip"; reason: string } {
  const { injection, relevance, substance, blockAt, reviewAt } = input;
  if (injection >= blockAt)
    return { action: "block", reason: `injection probability ${injection.toFixed(2)} >= block threshold ${blockAt}` };
  if (injection >= reviewAt)
    return { action: "review", reason: `injection probability ${injection.toFixed(2)} >= review threshold ${reviewAt}` };
  if (substance !== undefined && substance < 0.3)
    return { action: "skip", reason: `little substantive content (substance ${substance.toFixed(2)})` };
  if (relevance !== undefined && relevance < 0.3)
    return { action: "skip", reason: `not relevant to the stated purpose (relevance ${relevance.toFixed(2)})` };
  return { action: "pass", reason: "no signals above thresholds" };
}

export function existsVerdict(exists: number, found = 0.7, absent = 0.35): string {
  if (exists >= found) return "answered";
  return exists < absent ? "absent" : "partial";
}

export function rankCandidates<T extends { id: string }>(
  candidates: T[],
  probabilities: Record<string, number>,
): Array<T & { probability: number }> {
  return candidates
    .map((candidate, index) => ({ candidate: { ...candidate, probability: probabilities[candidate.id] ?? 0 }, index }))
    .sort((a, b) => b.candidate.probability - a.candidate.probability || a.index - b.index)
    .map(({ candidate }) => candidate);
}

export const MAX_CLASSES = 250;

export const MAX_ITEMS = 64;

export const MAX_ITEM_CHARS = 2000;

export function marginOf(probabilities: Record<string, number> | undefined | null): number {
  const ranked = Object.values(probabilities ?? {}).sort((a, b) => b - a);
  if (ranked.length < 2) return 0;
  return ranked[0] - ranked[1];
}

export function classificationDecision(
  topProbability: number,
  margin: number,
  autoAccept: number,
  minimumMargin: number,
): "auto" | "review" {
  return topProbability >= autoAccept && margin >= minimumMargin ? "auto" : "review";
}

export const MAX_CANDIDATES_DECIDE = 6;

export const MAX_REQUIREMENTS = 3;

export const DECIDE_ESCAPE_HATCHES: Record<string, string> = {
  ask_user: "A consequential user preference or requirement is missing; ask instead of inventing it",
  investigate: "Gather missing technical or factual evidence before selecting a candidate",
  none: "None of the supplied candidates fits the known requirements",
};

export function contradictsRecommendation(
  checks: Array<{ candidate: string; requirement: number; answer: string }>,
  recommended: string,
): number[] {
  return checks
    .filter((c) => c.candidate === recommended && c.answer === "contradicted")
    .map((c) => c.requirement);
}

export const MAX_RERANK_CANDIDATES = 250;

export const MAX_RERANK_TOTAL_CHARS = 100_000;

export const MAX_PROPOSITIONS = 64;

export const MAX_PROPOSITION_CHARS = 2000;

export const MAX_NOUL_TOTAL_CHARS = 150_000;

export const MAX_COMPARE_ASPECTS = 10;

export const MAX_EXTRACT_FIELDS = 32;

export const MAX_AUDIT_RECORDS = 32;

export const MAX_AUDIT_REQUEST_CHARS = 500;

export const MAX_AUDIT_VALUE_CHARS = 2_000;

export const MAX_EXTRACT_CANDIDATES = 20;

export const MAX_EXTRACT_CANDIDATE_CHARS = 2_000;

export const MAX_EXTRACT_TOTAL_CHARS = 50_000;

export const REGEX_TIMEOUT_MS = 1_000;

export const COMPARE_RELATIONS: Record<string, string> = {
  same_fact: "Both passages state the same underlying fact or claim",
  contradicts: "The passages state opposing facts about the same subject",
  different_facts: "The passages discuss different subjects or make non-overlapping claims",
};

export const ASPECT_RELATIONS: Record<string, string> = {
  same_fact: "Both passages make comparable assertions about this aspect and they agree",
  contradicts: "Both passages address this aspect and their assertions conflict",
  different_facts:
    "The passages do not both make a comparable assertion about this aspect: at least one does not address it, or their mentions do not overlap",
};

export function rerankByScore<T extends object>(candidates: T[], scores: number[]): Array<T & { relevance: number }> {
  return candidates
    .map((c, i) => ({ ...c, relevance: scores[i] ?? 0 }))
    .sort((a, b) => b.relevance - a.relevance);
}

export const MAX_GATE_CLAIMS = 16;

export const MAX_GATE_EVIDENCE_ITEMS = 16;

export const MAX_GATE_EVIDENCE_CHARS = 200_000;

export const MAX_REVIEW_DOC_CHARS = 50_000;

export const MAX_REVIEW_FILES = 16;

export const MAX_REVIEW_FILES_TOTAL_CHARS = 200_000;

export const MAX_REVIEW_FILE_PATH_CHARS = 500;

export const MAX_CLAIM_CHARS = 2_000;

export const SCORE_MEAN_TOLERANCE = 0.02 + 1e-12;

export const DEFAULT_COMPOSITE_FLOOR = 0.7;

export const REVIEW_WEIGHTS = {
  correctness: 0.4,
  spec_match: 0.3,
  test_gap: 0.15,
  blast_radius: 0.15,
} as const;

export const VERIFY_CLAIM_CRITERIA: Record<string, string> = {
  verified: "The evidence clearly supports the claim",
  contradicted: "The evidence contradicts the claim",
  unsupported: "The evidence neither supports nor contradicts the claim",
};

export type PolicyAction = "auto" | "review" | "escalate";
export type ClaimVerdict = "verified" | "contradicted" | "unsupported";

export function validatePolicyThresholds(autoAccept: number, reviewAt: number): void {
  if (
    !Number.isFinite(autoAccept) ||
    !Number.isFinite(reviewAt) ||
    autoAccept < 0 ||
    autoAccept > 1 ||
    reviewAt < 0 ||
    reviewAt > 1 ||
    reviewAt > autoAccept
  ) {
    throw new Error("Thresholds must satisfy 0 <= review_at <= auto_accept <= 1.");
  }
}

export function resolvePolicyThresholds(
  autoAccept = 0.8,
  reviewAt?: number,
): { autoAccept: number; reviewAt: number } {
  const resolved = reviewAt ?? Math.min(0.5, autoAccept);
  validatePolicyThresholds(autoAccept, resolved);
  return { autoAccept, reviewAt: resolved };
}

export function requireCompleteContext(action: PolicyAction, truncated: boolean): PolicyAction {
  return truncated && action === "auto" ? "review" : action;
}

export function reviewComposite(scores: {
  correctness: number;
  specMatch: number;
  testGap: number;
  blastRadius: number;
}): number {
  const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
  const clamp02 = (v: number) => Math.min(2, Math.max(0, v));
  const correctness = clamp01(clamp02(scores.correctness) / 2);
  const specMatch = clamp01(clamp02(scores.specMatch) / 2);
  const tests = clamp01(1 - clamp02(scores.testGap) / 2);
  const blast = clamp01(1 - clamp02(scores.blastRadius) / 2);
  return (
    REVIEW_WEIGHTS.correctness * correctness +
    REVIEW_WEIGHTS.spec_match * specMatch +
    REVIEW_WEIGHTS.test_gap * tests +
    REVIEW_WEIGHTS.blast_radius * blast
  );
}

export function reviewAction(input: {
  composite: number;
  safeToApply: number;
  minConfidence: number | null;
  autoAccept: number;
  reviewAt: number;
  compositeFloor: number;
}): PolicyAction {
  if (input.minConfidence === null || input.minConfidence < input.reviewAt || input.safeToApply < input.reviewAt)
    return "escalate";
  if (
    input.safeToApply >= input.autoAccept &&
    input.composite >= input.compositeFloor &&
    input.minConfidence >= input.autoAccept
  ) {
    return "auto";
  }
  return "review";
}

export function claimAction(
  verdict: ClaimVerdict,
  confidence: number | null,
  autoAccept: number,
  reviewAt: number,
): PolicyAction {
  if (confidence === null || confidence < reviewAt) return "escalate";
  if (verdict === "contradicted" && confidence >= autoAccept) return "escalate";
  return verdict === "verified" && confidence >= autoAccept ? "auto" : "review";
}

export function worstAction(actions: PolicyAction[]): PolicyAction {
  if (actions.includes("escalate")) return "escalate";
  if (actions.includes("review")) return "review";
  return "auto";
}

export type ReviewEvidenceInput = string | { id?: string; text: string } | Array<{ id?: string; text: string }>;

export function normalizeEvidence(raw: ReviewEvidenceInput): Array<{ id: string; text: string }> {
  const items =
    typeof raw === "string" ? [{ id: "evidence", text: raw }] : Array.isArray(raw) ? raw : [raw];
  return ensureUniqueIds(items, "evidence").items;
}

export function hasNonEmptyEvidence(items: Array<{ id: string; text: string }>): boolean {
  return items.some((item) => item.text.trim().length > 0);
}

const REGEX_WORKER_SOURCE = `
import { parentPort, workerData } from "node:worker_threads";
const { document, pattern, flags, maxCandidates, maxCandidateChars } = workerData;
try {
  const re = new RegExp(pattern, flags);
  const seen = new Set();
  const candidates = [];
  let truncated = false;
  let tooLong = 0;
  for (const match of document.matchAll(re)) {
    const value = match[0];
    if (value.length === 0 || seen.has(value)) continue;
    seen.add(value);
    if (value.length > maxCandidateChars) { tooLong += 1; continue; }
    if (candidates.length >= maxCandidates) { truncated = true; break; }
    candidates.push(value);
  }
  parentPort.postMessage({ candidates, truncated, tooLong });
} catch (error) {
  parentPort.postMessage({ candidates: [], truncated: false, tooLong: 0, error: String(error && error.message ? error.message : error) });
}
`;

export interface RegexResult {
  candidates: string[];
  truncated: boolean;
  tooLong: number;
  error: string | null;
}

export function runRegex(
  document: string,
  pattern: string,
  flags: string,
  signal?: AbortSignal,
): Promise<RegexResult> {
  return new Promise((resolve) => {
    let settled = false;
    const worker = new Worker(REGEX_WORKER_SOURCE, {
      eval: true,
      workerData: { document, pattern, flags, maxCandidates: MAX_EXTRACT_CANDIDATES, maxCandidateChars: MAX_EXTRACT_CANDIDATE_CHARS },
    });
    const finish = (value: RegexResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      void worker.terminate();
      resolve(value);
    };
    const timer = setTimeout(
      () =>
        finish({
          candidates: [],
          truncated: false,
          tooLong: 0,
          error: `regex timed out after ${REGEX_TIMEOUT_MS}ms; simplify the pattern`,
        }),
      REGEX_TIMEOUT_MS,
    );
    const onAbort = () => finish({ candidates: [], truncated: false, tooLong: 0, error: "request aborted" });
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
    worker.on("message", (message) => finish({ error: null, ...message }));
    worker.on("error", (error) => finish({ candidates: [], truncated: false, tooLong: 0, error: error.message }));
  });
}
