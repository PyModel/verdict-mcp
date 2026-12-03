export const ROUNDING_STEP = 0.005;
export const MAX_SUM_DRIFT = 0.05;
export const ARGMAX_TOLERANCE = 0.01 + 1e-9;
export const SCORE_MEAN_TOLERANCE = 0.02 + 1e-12;

export type Distribution = Record<string, number>;
export type AnswerRejection = { ok: false; code: "malformed_answer" | "invalid_distribution" | "invalid_choice" | "invalid_noul" | "invalid_confidence"; reason: string };
export type Reading<T> = ({ ok: true } & T) | AnswerRejection;
export interface ChoiceReading { choice: string; probabilities: Distribution; confidence: number | null }
export interface ScoreReading { score: number; probabilities: Distribution | null; confidence: number | null }
export interface InputTooLarge { tokens: number; limit: number }

const reject = (code: AnswerRejection["code"], reason: string): AnswerRejection => ({ ok: false, code, reason });
const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const typeOk = (a: Record<string, unknown>, t: string): boolean => a.type == null || a.type === t;

function pairs(value: unknown): Record<string, unknown> | null {
  if (isObj(value)) return value;
  if (!Array.isArray(value)) return null;
  const entries: [string, unknown][] = [];
  const seen = new Set<string>();
  for (const e of value) {
    if (!isObj(e)) return null;
    const k = e.key ?? e.option ?? e.label;
    if (typeof k !== "string" || seen.has(k)) return null;
    seen.add(k);
    entries.push([k, e.probability ?? e.p]);
  }
  return Object.fromEntries(entries);
}

export function readDistribution(value: unknown, keys: readonly string[]): Reading<{ probabilities: Distribution }> {
  const raw = pairs(value);
  if (!raw || Object.keys(raw).length !== keys.length) return reject("invalid_distribution", "distribution must contain exactly the criteria keys");
  const entries: [string, number][] = [];
  let sum = 0, nonzero = 0;
  for (const key of keys) {
    if (!Object.hasOwn(raw, key)) return reject("invalid_distribution", "distribution must contain exactly the criteria keys");
    const p = raw[key];
    if (typeof p !== "number" || !Number.isFinite(p) || p < 0 || p > 1) return reject("invalid_distribution", "distribution must contain finite probabilities in [0,1]");
    entries.push([key, p]);
    sum += p;
    if (p > 0) nonzero++;
  }
  const tol = Math.min(MAX_SUM_DRIFT, Math.max(0.01, ROUNDING_STEP * nonzero)) + 1e-9;
  return Math.abs(sum - 1) > tol ? reject("invalid_distribution", "distribution must sum to approximately 1") : { ok: true, probabilities: Object.fromEntries(entries) };
}

const confidenceOf = (a: Record<string, unknown>): Reading<{ confidence: number | null }> =>
  a.confidence == null ? { ok: true, confidence: null } : typeof a.confidence === "number" && Number.isFinite(a.confidence) ? { ok: true, confidence: a.confidence } : reject("invalid_confidence", "confidence must be finite or null");

export function checkNoul(answer: unknown): Reading<{ noul: number }> {
  if (!isObj(answer) || !typeOk(answer, "noul")) return reject("malformed_answer", "missing answer or wrong type");
  if (answer.noul == null) {
    const dist = readDistribution(answer.probabilities, ["true", "false"]);
    return dist.ok ? { ok: true, noul: dist.probabilities.true } : reject("invalid_noul", "noul must be finite in [0,1]");
  }
  return typeof answer.noul === "number" && Number.isFinite(answer.noul) && answer.noul >= 0 && answer.noul <= 1 ? { ok: true, noul: answer.noul } : reject("invalid_noul", "noul must be finite in [0,1]");
}

export function checkChoice(answer: unknown, keys: Iterable<string>): Reading<ChoiceReading> {
  if (!isObj(answer) || !typeOk(answer, "choice")) return reject("malformed_answer", "missing answer or wrong type");
  const expected = [...new Set(keys)];
  const dist = readDistribution(answer.probabilities, expected);
  if (!dist.ok) return dist;
  const { probabilities } = dist;
  let top = -1, topKey = expected[0];
  for (const k of expected) if (probabilities[k] > top) { top = probabilities[k]; topKey = k; }
  const choice = answer.choice == null ? topKey : answer.choice;
  if (typeof choice !== "string" || !Object.hasOwn(probabilities, choice)) return reject("invalid_choice", "choice is outside criteria");
  if (top - probabilities[choice] > ARGMAX_TOLERANCE) return reject("invalid_choice", "choice is not a distribution maximum");
  const conf = confidenceOf(answer);
  return conf.ok ? { ok: true, choice, probabilities, confidence: conf.confidence } : conf;
}

function medianLevel(levels: readonly string[], probabilities: Distribution): number {
  let mass = 0;
  for (const level of levels) { mass += probabilities[level]; if (mass >= 0.5) return Number(level); }
  return Number(levels[levels.length - 1]);
}

export function checkScore(answer: unknown, levels: readonly string[], options: { requireDistribution?: boolean } = {}): Reading<ScoreReading> {
  if (!isObj(answer) || !typeOk(answer, "score")) return reject("malformed_answer", "missing answer or wrong type");
  const values = levels.map((l) => (l.trim() === "" ? Number.NaN : Number(l)));
  if (!values.length || values.some((v) => !Number.isFinite(v))) return reject("invalid_choice", "score is outside criteria levels");
  const low = Math.min(...values), high = Math.max(...values);
  const given = typeof answer.score === "number" && Number.isFinite(answer.score) ? answer.score : null;
  if (answer.score != null && (given === null || given < low || given > high)) return reject("invalid_choice", "score is outside criteria levels");
  const conf = confidenceOf(answer);
  if (!conf.ok) return conf;
  if (answer.probabilities == null) {
    if (options.requireDistribution) return reject("invalid_distribution", "distribution must contain exactly the criteria keys");
    return given === null ? reject("invalid_choice", "score is outside criteria levels") : { ok: true, score: given, probabilities: null, confidence: conf.confidence };
  }
  const dist = readDistribution(answer.probabilities, levels);
  if (!dist.ok) return dist;
  const { probabilities } = dist;
  let mean = 0;
  for (let i = 0; i < levels.length; i++) mean += values[i] * probabilities[levels[i]];
  if (given === null) return { ok: true, score: Math.min(high, Math.max(low, mean)), probabilities, confidence: conf.confidence };
  return Math.abs(mean - given) <= SCORE_MEAN_TOLERANCE || given === medianLevel(levels, probabilities)
    ? { ok: true, score: given, probabilities, confidence: conf.confidence }
    : reject("invalid_choice", "score does not match its distribution");
}

const unitConf = (a: unknown): unknown => !isObj(a) || a.confidence == null || (typeof a.confidence === "number" && Number.isFinite(a.confidence) && a.confidence >= 0 && a.confidence <= 1) ? a : { ...a, confidence: null };
export const readNoul = (answer: unknown): number | null => { const r = checkNoul(answer); return r.ok ? r.noul : null; };
export const readChoice = (answer: unknown, keys: Iterable<string>): ChoiceReading | null => { const r = checkChoice(unitConf(answer), keys); return r.ok ? { choice: r.choice, probabilities: r.probabilities, confidence: r.confidence } : null; };
export const readScore = (answer: unknown, levels: readonly string[]): ScoreReading | null => { const r = checkScore(unitConf(answer), levels); return r.ok ? { score: r.score, probabilities: r.probabilities, confidence: r.confidence } : null; };

const BATCH_LIMIT = /^input \((\d+) tokens\) is too large to process\. increase the physical batch size \(current batch size: (\d+)\)/;
const CONTEXT_LIMIT = /^(?:input|request) \((\d+) tokens\) (?:is larger than the max|exceeds the available) context size \((\d+) tokens\)/;

export function readInputTooLarge(body: unknown): InputTooLarge | null {
  const err = isObj(body) && isObj(body.error) ? body.error : null;
  if (!err) return null;
  if (err.type === "exceed_context_size_error" && Number.isSafeInteger(err.n_prompt_tokens) && Number.isSafeInteger(err.n_ctx)) return { tokens: err.n_prompt_tokens as number, limit: err.n_ctx as number };
  const m = typeof err.message === "string" ? BATCH_LIMIT.exec(err.message) ?? CONTEXT_LIMIT.exec(err.message) : null;
  return m ? { tokens: Number(m[1]), limit: Number(m[2]) } : null;
}

export const inputTooLargeMessage = ({ tokens, limit }: InputTooLarge): string =>
  `The input is ${tokens} tokens, but the Jev endpoint reads at most ${limit} per request. Send less text, or raise the server's context and batch size.`;
