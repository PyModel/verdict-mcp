import { IMAGES_UNSUPPORTED, local } from "./transports/local.js";
import { typesafe } from "./transports/typesafe.js";
import { openrouter } from "./transports/openrouter.js";
import { cloudflare } from "./transports/cloudflare.js";
import { vercel } from "./transports/vercel.js";
import { checkChoice, checkNoul, checkScore } from "./answers.js";
import { isRecord } from "./transports/http.js";
import type { AskConfig, AskResult, BuiltinDriver, Env, JevAnswer, JevTransport, JevTransportInput, JevTransportReply, RejectionCode } from "./types.js";

export type { AskConfig, AskResult, BuiltinDriver, Env, JevAnswer, JevTransport, JevTransportInput, JevTransportReply, RejectionCode } from "./types.js";

const drivers: readonly BuiltinDriver[] = [local, typesafe, openrouter, cloudflare, vercel];
const providerNames = new Set<string>(drivers.map((d) => d.name));

class ConfigurationError extends Error {}

export function resolveTransport(env: Env = process.env): JevTransport {
  const explicit = (env.JEV_PROVIDER ?? "auto").toLowerCase();
  const driver = explicit === "auto" ? drivers.find((d) => d.isConfigured(env)) : drivers.find((d) => d.name === explicit);
  if (!driver) {
    throw new ConfigurationError(explicit === "auto"
      ? "JEV_API_BASE_URL is not set (point it at your local Jev-compatible endpoint); no TYPESAFE_API_KEY, OPENROUTER_API_KEY (sk-or-), Cloudflare token (CLOUDFLARE_API_TOKEN or JEV_CLOUDFLARE_API_TOKEN) + CLOUDFLARE_ACCOUNT_ID, or AI_GATEWAY_API_KEY found either. Set one, or JEV_PROVIDER to choose explicitly."
      : "Unknown JEV_PROVIDER; choose local, typesafe, openrouter, cloudflare, vercel, or auto.");
  }
  if (explicit !== "auto") {
    try { driver.assertConfigured(env); } catch (e) { throw new ConfigurationError(`JEV_PROVIDER=${driver.name} but ${(e as Error).message}`); }
  }
  try { return driver.create(env); } catch (e) { throw new ConfigurationError((e as Error).message); }
}

export function imageSupportError(transport: JevTransport, images: readonly string[] | undefined): string | null {
  if (!images?.length || transport.supportsImages === true) return null;
  const name = typeof transport.name === "string" && providerNames.has(transport.name) ? transport.name : "unknown";
  return `Jev provider ${name} does not accept images; images are sent only to a local Verdict endpoint (JEV_PROVIDER=local).`;
}

const safeField = (e: unknown, k: "status" | "code") => { try { return (e as Record<string, unknown> | null | undefined)?.[k]; } catch { return undefined; } };

export async function ask(input: JevTransportInput, config: AskConfig = {}): Promise<AskResult> {
  let transport: JevTransport;
  try { transport = config.transport ?? resolveTransport(config.env); }
  catch (e) { return { ok: false, code: "configuration_error", message: e instanceof ConfigurationError ? e.message : "Jev provider configuration failed" }; }
  const provider = typeof transport.name === "string" && providerNames.has(transport.name) ? transport.name : "unknown";
  const imageError = imageSupportError(transport, input.images);
  if (imageError) return { ok: false, code: "images_unsupported", message: imageError };
  const fail = (id: string, code: RejectionCode, reason: string): AskResult => ({ ok: false, code, message: `Jev provider ${provider} question ${id}: ${reason}` });
  if (!isRecord(input.questions)) return fail("<response>", "invalid_criteria", "questions must be an object");
  const ids = Object.keys(input.questions);
  const optionKeys = new Map<string, string[] | null>();
  for (const id of ids) {
    const q = input.questions[id];
    if (!isRecord(q)) return fail(id, "malformed_answer", "missing answer or wrong type");
    if (q.type === "noul") { optionKeys.set(id, null); continue; }
    const keys = q.type === "score" && Array.isArray(q.criteria) ? q.criteria.map((_, i) => String(i)) : q.type === "choice" && isRecord(q.criteria) ? Object.keys(q.criteria) : null;
    if (!keys?.length) return fail(id, "invalid_criteria", "invalid question criteria");
    optionKeys.set(id, keys);
  }
  let reply: JevTransportReply;
  try { reply = await transport.ask(input); }
  catch (error) {
    const rs = safeField(error, "status");
    const status = typeof rs === "number" && Number.isInteger(rs) && rs >= 100 && rs < 600 ? rs : undefined;
    if (safeField(error, "code") === "input_too_large" && error instanceof Error) return { ok: false, code: "input_too_large", message: error.message };
    if (status === 501 && input.images?.length) return { ok: false, code: "images_unsupported", message: IMAGES_UNSUPPORTED };
    if (status === 429) return { ok: false, code: "rate_limited", message: `Jev provider ${provider}: rate limited (HTTP 429)` };
    if (status !== undefined && status >= 500) return { ok: false, code: "unavailable", message: `Jev provider ${provider}: unavailable (HTTP ${status})` };
    return { ok: false, code: "request_failed", message: `Jev provider ${provider}: request failed${status !== undefined ? ` (HTTP ${status})` : ""}` };
  }
  if (!isRecord(reply) || !isRecord(reply.answers)) return fail("<response>", "malformed_answer", "answers must be an object");
  const answers = reply.answers;
  for (const id of ids) if (!Object.hasOwn(answers, id)) return fail(id, "answer_id_mismatch", "missing answer");
  if (Object.keys(answers).length !== ids.length) return fail("<response>", "answer_id_mismatch", "unexpected answer ID");
  const validated: [string, JevAnswer][] = [];
  for (const id of ids) {
    const ans = answers[id], keys = optionKeys.get(id);
    if (!keys) {
      const r = checkNoul(ans);
      if (!r.ok) return fail(id, r.code, r.reason);
      validated.push([id, { type: "noul", noul: r.noul }]);
    } else if ((input.questions[id] as Record<string, unknown>).type === "choice") {
      const r = checkChoice(ans, keys);
      if (!r.ok) return fail(id, r.code, r.reason);
      validated.push([id, { type: "choice", choice: r.choice, probabilities: r.probabilities, confidence: r.confidence }]);
    } else {
      const r = checkScore(ans, keys, { requireDistribution: true });
      if (!r.ok) return fail(id, r.code, r.reason);
      validated.push([id, { type: "score", score: r.score, probabilities: r.probabilities as Record<string, number>, confidence: r.confidence }]);
    }
  }
  if (!isRecord(reply.usage) || !Number.isSafeInteger(reply.usage.input_tokens) || (reply.usage.input_tokens as number) < 0 || !Number.isSafeInteger(reply.usage.output_tokens) || (reply.usage.output_tokens as number) < 0) {
    return fail("<response>", "invalid_usage", "usage counters must be non-negative safe integers");
  }
  if (typeof reply.model !== "string" || !reply.model.trim()) return fail("<response>", "invalid_model", "effective model must be nonempty");
  return { ok: true, answer: Object.fromEntries(validated), usage: reply.usage as JevTransportReply["usage"], provider, model: reply.model, ...(typeof reply.mode === "string" ? { mode: reply.mode } : {}) };
}
