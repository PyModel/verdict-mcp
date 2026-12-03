import { choice, readChoice } from "@pymodel/verdict-mcp-agent-tools";
import { contradictsRecommendation, DECIDE_ESCAPE_HATCHES } from "./lib.js";
import type { VerdictRuntime } from "./provider.js";

export interface DecideCandidate { id: string; description: string }
export interface DecideInput { decision: string; evidence: string; priorities: string; candidates: readonly DecideCandidate[]; requirements?: readonly string[]; escape_hatches?: boolean; escalate_on_contradiction?: boolean }

const DECIDE_CHECK_KEYS = new Set(["supported", "contradicted", "unknown"]);
const REL_CRITERIA = { supported: "The evidence and mechanism support this specific requirement", contradicted: "The evidence or mechanism contradicts this specific requirement, not merely another requirement", unknown: "Relevant evidence is missing; neither satisfaction nor violation is established" };

export async function evaluateDecide(input: DecideInput, runtime: VerdictRuntime, signal: AbortSignal | undefined, images: readonly string[] = [], client?: string) {
  if (input.candidates.length < 2) throw new Error("verdict_decide requires at least 2 candidates.");
  const includeHatches = input.escape_hatches ?? true, requirements = input.requirements ?? [];
  const seen = new Set<string>();
  for (const c of input.candidates) {
    if (seen.has(c.id)) throw new Error(`Duplicate candidate id: ${c.id}`);
    seen.add(c.id);
    if (includeHatches && Object.hasOwn(DECIDE_ESCAPE_HATCHES, c.id)) throw new Error(`Candidate id "${c.id}" collides with an escape hatch; rename it or set escape_hatches: false.`);
  }
  const candidateKeys = input.candidates.map((c, i) => ({ ...c, key: `option_${i}` })), keySet = new Set(candidateKeys.map((c) => c.key));
  const criteria: Record<string, string> = Object.fromEntries(candidateKeys.map((c) => [c.key, c.description]));
  if (includeHatches) Object.assign(criteria, DECIDE_ESCAPE_HATCHES);
  const questions: Record<string, unknown> = {
    recommendation: choice(`Which candidate best fits the decision, evidence, and priorities? ${includeHatches ? "Select a candidate or an escape hatch. " : ""}Do not invent missing facts, preferences, or approvals.`, criteria),
  };
  candidateKeys.forEach((_c, i) => requirements.forEach((_r, j) => {
    questions[`check_${i}_${j}`] = choice(`How does the mechanism in candidates[${i}] relate to requirements[${j}], using the evidence? Judge only this property, not the candidate overall desirability. Missing evidence is not contradiction.`, REL_CRITERIA);
  }));
  const { answers, usage, provider, model } = await runtime.ask({ decision: input.decision, evidence: input.evidence, priorities: input.priorities, candidates: candidateKeys.map((c) => ({ id: c.key, description: c.description })), requirements }, questions, signal, images, client);
  const keyToId = new Map(candidateKeys.map((c) => [c.key, c.id]));
  const rec = readChoice(answers.recommendation, new Set([...candidateKeys.map((c) => c.key), ...(includeHatches ? Object.keys(DECIDE_ESCAPE_HATCHES) : [])]));
  const recKey = rec?.choice ?? null;
  const checks = candidateKeys.flatMap((c, i) => requirements.map((_, j) => ({ candidate: c.id, requirement: j, answer: readChoice(answers[`check_${i}_${j}`], DECIDE_CHECK_KEYS)?.choice ?? "invalid_response" })));
  const contradicted = recKey && keySet.has(recKey) ? contradictsRecommendation(checks.filter((c) => c.answer !== "invalid_response"), keyToId.get(recKey) ?? "") : [];
  const escalating = Boolean(input.escalate_on_contradiction) && contradicted.length > 0;
  return {
    tool: "verdict_decide" as const, model, provider,
    recommendation: rec
      ? { selected: escalating ? null : keySet.has(recKey!) ? (keyToId.get(recKey!) ?? recKey!) : recKey!, escaped: escalating ? false : recKey !== null && !keySet.has(recKey), confidence: rec.confidence, probabilities: Object.fromEntries(Object.entries(rec.probabilities).map(([k, p]) => [keySet.has(k) ? keyToId.get(k) : k, p])), contradicted_requirements: contradicted, ...(escalating ? { status: "escalate" as const } : {}) }
      : { selected: null, escaped: null, confidence: null, probabilities: null, contradicted_requirements: [], status: "invalid_response" as const },
    requirements_checked: requirements.length, checks,
    warnings: contradicted.length ? [`Requirement${contradicted.length > 1 ? "s" : ""} ${contradicted.map((i) => i + 1).join(", ")} contradicted by the recommended candidate; inspect before acting`] : [],
    usage,
  };
}
