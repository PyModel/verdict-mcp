export const ROUNDING_STEP = 0.005;
export const MAX_SUM_DRIFT = 0.05;
export const ARGMAX_TOLERANCE = 0.01 + 1e-9;
export const SCORE_MEAN_TOLERANCE = 0.02 + 1e-12;

export type Distribution = Record<string, number>;

export type AnswerRejection = {
  ok: false;
  code: "malformed_answer" | "invalid_distribution" | "invalid_choice" | "invalid_noul" | "invalid_confidence";
  reason: string;
};

export type Reading<T> = ({ ok: true } & T) | AnswerRejection;

const reject = (code: AnswerRejection["code"], reason: string): AnswerRejection => ({ ok: false, code, reason });

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function pairs(value: unknown): Record<string, unknown> | null {
  if (record(value)) return value;
  if (!Array.isArray(value)) return null;
  const entries: [string, unknown][] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!record(entry)) return null;
    const key = entry.key ?? entry.option ?? entry.label;
    if (typeof key !== "string" || seen.has(key)) return null;
    seen.add(key);
    entries.push([key, entry.probability ?? entry.p]);
  }
  return Object.fromEntries(entries);
}

export function readDistribution(value: unknown, keys: readonly string[]): Reading<{ probabilities: Distribution }> {
  const raw = pairs(value);
  if (!raw || Object.keys(raw).length !== keys.length || keys.some((key) => !Object.hasOwn(raw, key))) {
    return reject("invalid_distribution", "distribution must contain exactly the criteria keys");
  }
  const entries: [string, number][] = [];
  let sum = 0;
  for (const key of keys) {
    const p = raw[key];
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) {
      return reject("invalid_distribution", "distribution must contain finite probabilities in [0,1]");
    }
    entries.push([key, p]);
    sum += p;
  }
  const nonzero = entries.filter(([, p]) => p > 0).length;
  const tolerance = Math.min(MAX_SUM_DRIFT, Math.max(0.01, ROUNDING_STEP * nonzero)) + 1e-9;
  if (Math.abs(sum - 1) > tolerance) return reject("invalid_distribution", "distribution must sum to approximately 1");
  return { ok: true, probabilities: Object.fromEntries(entries) };
}

function typeMatches(answer: Record<string, unknown>, type: string): boolean {
  return answer.type === undefined || answer.type === null || answer.type === type;
}

function confidenceOf(answer: Record<string, unknown>): Reading<{ confidence: number | null }> {
  const value = answer.confidence;
  if (value === undefined || value === null) return { ok: true, confidence: null };
  if (typeof value !== "number" || !Number.isFinite(value)) return reject("invalid_confidence", "confidence must be finite or null");
  return { ok: true, confidence: value };
}

export function checkNoul(answer: unknown): Reading<{ noul: number }> {
  if (!record(answer) || !typeMatches(answer, "noul")) return reject("malformed_answer", "missing answer or wrong type");
  const value = answer.noul;
  if (value === undefined || value === null) {
    const distribution = readDistribution(answer.probabilities, ["true", "false"]);
    if (distribution.ok) return { ok: true, noul: distribution.probabilities.true };
    return reject("invalid_noul", "noul must be finite in [0,1]");
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    return reject("invalid_noul", "noul must be finite in [0,1]");
  }
  return { ok: true, noul: value };
}

export interface ChoiceReading {
  choice: string;
  probabilities: Distribution;
  confidence: number | null;
}

export function checkChoice(answer: unknown, keys: Iterable<string>): Reading<ChoiceReading> {
  if (!record(answer) || !typeMatches(answer, "choice")) return reject("malformed_answer", "missing answer or wrong type");
  const expected = [...new Set(keys)];
  const distribution = readDistribution(answer.probabilities, expected);
  if (!distribution.ok) return distribution;
  const probabilities = distribution.probabilities;
  const top = Math.max(...expected.map((key) => probabilities[key]));
  let choice = answer.choice;
  if (choice === undefined || choice === null) {
    choice = expected.find((key) => probabilities[key] === top);
  }
  if (typeof choice !== "string" || !Object.hasOwn(probabilities, choice)) return reject("invalid_choice", "choice is outside criteria");
  if (top - probabilities[choice] > ARGMAX_TOLERANCE) return reject("invalid_choice", "choice is not a distribution maximum");
  const confidence = confidenceOf(answer);
  if (!confidence.ok) return confidence;
  return { ok: true, choice, probabilities, confidence: confidence.confidence };
}

export interface ScoreReading {
  score: number;
  probabilities: Distribution | null;
  confidence: number | null;
}

function medianLevel(levels: readonly string[], probabilities: Distribution): number {
  let mass = 0;
  for (const level of levels) {
    mass += probabilities[level];
    if (mass >= 0.5) return Number(level);
  }
  return Number(levels[levels.length - 1]);
}

export function checkScore(answer: unknown, levels: readonly string[], options: { requireDistribution?: boolean } = {}): Reading<ScoreReading> {
  if (!record(answer) || !typeMatches(answer, "score")) return reject("malformed_answer", "missing answer or wrong type");
  const values = levels.map(Number);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const given = typeof answer.score === "number" && Number.isFinite(answer.score) ? answer.score : null;
  if (answer.score !== undefined && answer.score !== null && (given === null || given < low || given > high)) {
    return reject("invalid_choice", "score is outside criteria levels");
  }
  const confidence = confidenceOf(answer);
  if (!confidence.ok) return confidence;
  if (answer.probabilities === undefined || answer.probabilities === null) {
    if (options.requireDistribution) return reject("invalid_distribution", "distribution must contain exactly the criteria keys");
    if (given === null) return reject("invalid_choice", "score is outside criteria levels");
    return { ok: true, score: given, probabilities: null, confidence: confidence.confidence };
  }
  const distribution = readDistribution(answer.probabilities, levels);
  if (!distribution.ok) return distribution;
  const probabilities = distribution.probabilities;
  const mean = levels.reduce((sum, level) => sum + Number(level) * probabilities[level], 0);
  if (given === null) return { ok: true, score: Math.min(high, Math.max(low, mean)), probabilities, confidence: confidence.confidence };
  const agrees = Math.abs(mean - given) <= SCORE_MEAN_TOLERANCE || given === medianLevel(levels, probabilities);
  if (!agrees) return reject("invalid_choice", "score does not match its distribution");
  return { ok: true, score: given, probabilities, confidence: confidence.confidence };
}

export function readNoul(answer: unknown): number | null {
  const reading = checkNoul(answer);
  return reading.ok ? reading.noul : null;
}

function unitConfidence(answer: unknown): unknown {
  if (!record(answer)) return answer;
  const value = answer.confidence;
  const valid = typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
  return valid || value === undefined || value === null ? answer : { ...answer, confidence: null };
}

export function readChoice(answer: unknown, keys: Iterable<string>): ChoiceReading | null {
  const reading = checkChoice(unitConfidence(answer), keys);
  return reading.ok ? { choice: reading.choice, probabilities: reading.probabilities, confidence: reading.confidence } : null;
}

export function readScore(answer: unknown, levels: readonly string[]): ScoreReading | null {
  const reading = checkScore(unitConfidence(answer), levels);
  return reading.ok ? { score: reading.score, probabilities: reading.probabilities, confidence: reading.confidence } : null;
}

export interface InputTooLarge {
  tokens: number;
  limit: number;
}

const BATCH_LIMIT = /^input \((\d+) tokens\) is too large to process\. increase the physical batch size \(current batch size: (\d+)\)/;
const CONTEXT_LIMIT = /^(?:input|request) \((\d+) tokens\) (?:is larger than the max|exceeds the available) context size \((\d+) tokens\)/;

export function readInputTooLarge(body: unknown): InputTooLarge | null {
  const error = record(body) && record(body.error) ? body.error : null;
  if (!error) return null;
  if (error.type === "exceed_context_size_error" && Number.isSafeInteger(error.n_prompt_tokens) && Number.isSafeInteger(error.n_ctx)) {
    return { tokens: error.n_prompt_tokens as number, limit: error.n_ctx as number };
  }
  if (typeof error.message !== "string") return null;
  const match = BATCH_LIMIT.exec(error.message) ?? CONTEXT_LIMIT.exec(error.message);
  return match ? { tokens: Number(match[1]), limit: Number(match[2]) } : null;
}

export function inputTooLargeMessage({ tokens, limit }: InputTooLarge): string {
  return `The input is ${tokens} tokens, but the Jev endpoint reads at most ${limit} per request. Send less text, or raise the server's context and batch size.`;
}
