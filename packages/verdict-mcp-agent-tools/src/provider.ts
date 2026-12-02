import { IMAGES_UNSUPPORTED, local } from "./transports/local.js";
import { typesafe } from "./transports/typesafe.js";
import { openrouter } from "./transports/openrouter.js";
import { cloudflare } from "./transports/cloudflare.js";
import { vercel } from "./transports/vercel.js";
import { checkChoice, checkNoul, checkScore } from "./answers.js";

import type {
  AskConfig,
  AskResult,
  BuiltinDriver,
  Env,
  JevAnswer,
  JevTransport,
  JevTransportInput,
  JevTransportReply,
  RejectionCode,
} from "./types.js";

export type {
  AskConfig,
  AskResult,
  BuiltinDriver,
  Env,
  JevAnswer,
  JevTransport,
  JevTransportInput,
  JevTransportReply,
  RejectionCode,
} from "./types.js";

const drivers: readonly BuiltinDriver[] = [local, typesafe, openrouter, cloudflare, vercel];
const providerNames = new Set<string>(drivers.map((driver) => driver.name));

class ConfigurationError extends Error {}

export function resolveTransport(env: Env = process.env): JevTransport {
  const explicit = (env.JEV_PROVIDER ?? "auto").toLowerCase();
  if (explicit !== "auto") {
    const driver = drivers.find((candidate) => candidate.name === explicit);
    if (!driver) throw new ConfigurationError("Unknown JEV_PROVIDER; choose local, typesafe, openrouter, cloudflare, vercel, or auto.");
    try {
      driver.assertConfigured(env);
    } catch (error) {
      throw new ConfigurationError(`JEV_PROVIDER=${driver.name} but ${(error as Error).message}`);
    }
    try {
      return driver.create(env);
    } catch (error) {
      throw new ConfigurationError((error as Error).message);
    }
  }
  const driver = drivers.find((candidate) => candidate.isConfigured(env));
  if (!driver) {
    throw new ConfigurationError("JEV_API_BASE_URL is not set (point it at your local Jev-compatible endpoint); no TYPESAFE_API_KEY, OPENROUTER_API_KEY (sk-or-), Cloudflare token (CLOUDFLARE_API_TOKEN or JEV_CLOUDFLARE_API_TOKEN) + CLOUDFLARE_ACCOUNT_ID, or AI_GATEWAY_API_KEY found either. Set one, or JEV_PROVIDER to choose explicitly.");
  }
  try {
    return driver.create(env);
  } catch (error) {
    throw new ConfigurationError((error as Error).message);
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function imageSupportError(transport: JevTransport, images: readonly string[] | undefined): string | null {
  if (!images?.length || transport.supportsImages === true) return null;
  const name = typeof transport.name === "string" && providerNames.has(transport.name) ? transport.name : "unknown";
  return `Jev provider ${name} does not accept images; images are sent only to a local Verdict endpoint (JEV_PROVIDER=local).`;
}

export async function ask(input: JevTransportInput, config: AskConfig = {}): Promise<AskResult> {
  let transport: JevTransport;
  try {
    transport = config.transport ?? resolveTransport(config.env);
  } catch (error) {
    return {
      ok: false,
      code: "configuration_error",
      message: error instanceof ConfigurationError ? error.message : "Jev provider configuration failed",
    };
  }
  const provider = typeof transport.name === "string" && (providerNames.has(transport.name) )
    ? transport.name : "unknown";
  const imageError = imageSupportError(transport, input.images);
  if (imageError) return { ok: false, code: "images_unsupported", message: imageError };
  const fail = (id: string, code: RejectionCode, reason: string): AskResult => ({ ok: false, code, message: `Jev provider ${provider} question ${id}: ${reason}` });
  if (!record(input.questions)) return fail("<response>", "invalid_criteria", "questions must be an object");
  const ids = Object.keys(input.questions);
  const optionKeys = new Map<string, string[] | null>();
  for (const id of ids) {
    const question = input.questions[id];
    if (!record(question)) return fail(id, "malformed_answer", "missing answer or wrong type");
    if (question.type === "noul") {
      optionKeys.set(id, null);
      continue;
    }
    const keys = question.type === "score" && Array.isArray(question.criteria)
      ? question.criteria.map((_, index) => String(index))
      : question.type === "choice" && record(question.criteria) ? Object.keys(question.criteria) : null;
    if (!keys?.length) return fail(id, "invalid_criteria", "invalid question criteria");
    optionKeys.set(id, keys);
  }
  let reply: JevTransportReply;
  try {
    reply = await transport.ask(input);
  } catch (error) {
    let status: unknown;
    try {
      status = (error as { status?: unknown } | null | undefined)?.status;
    } catch {
      status = undefined;
    }
    const httpStatus = typeof status === "number" && Number.isInteger(status) && status >= 100 && status < 600 ? status : undefined;
    let code: unknown;
    try {
      code = (error as { code?: unknown } | null | undefined)?.code;
    } catch {
      code = undefined;
    }
    if (code === "input_too_large" && error instanceof Error) return { ok: false, code: "input_too_large", message: error.message };
    if (httpStatus === 501 && input.images?.length) return { ok: false, code: "images_unsupported", message: IMAGES_UNSUPPORTED };
    if (httpStatus === 429) return { ok: false, code: "rate_limited", message: `Jev provider ${provider}: rate limited (HTTP 429)` };
    if (httpStatus !== undefined && httpStatus >= 500) return { ok: false, code: "unavailable", message: `Jev provider ${provider}: unavailable (HTTP ${httpStatus})` };
    if (httpStatus !== undefined) return { ok: false, code: "request_failed", message: `Jev provider ${provider}: request failed (HTTP ${httpStatus})` };
    return { ok: false, code: "request_failed", message: `Jev provider ${provider}: request failed` };
  }
  if (!record(reply) || !record(reply.answers)) return fail("<response>", "malformed_answer", "answers must be an object");
  const answers = reply.answers as Record<string, unknown>;
  for (const id of ids) if (!Object.hasOwn(answers, id)) return fail(id, "answer_id_mismatch", "missing answer");
  if (Object.keys(answers).length !== ids.length) return fail("<response>", "answer_id_mismatch", "unexpected answer ID");
  const validated: [string, JevAnswer][] = [];
  for (const id of ids) {
    const answer = answers[id];
    const keys = optionKeys.get(id);
    if (!keys) {
      const reading = checkNoul(answer);
      if (!reading.ok) return fail(id, reading.code, reading.reason);
      validated.push([id, { type: "noul", noul: reading.noul }]);
      continue;
    }
    if ((input.questions[id] as Record<string, unknown>).type === "choice") {
      const reading = checkChoice(answer, keys);
      if (!reading.ok) return fail(id, reading.code, reading.reason);
      validated.push([id, { type: "choice", choice: reading.choice, probabilities: reading.probabilities, confidence: reading.confidence }]);
    } else {
      const reading = checkScore(answer, keys, { requireDistribution: true });
      if (!reading.ok) return fail(id, reading.code, reading.reason);
      validated.push([id, { type: "score", score: reading.score, probabilities: reading.probabilities as Record<string, number>, confidence: reading.confidence }]);
    }
  }
  if (!record(reply.usage) || !Number.isSafeInteger(reply.usage.input_tokens) || (reply.usage.input_tokens as number) < 0 || !Number.isSafeInteger(reply.usage.output_tokens) || (reply.usage.output_tokens as number) < 0) {
    return fail("<response>", "invalid_usage", "usage counters must be non-negative safe integers");
  }
  if (typeof reply.model !== "string" || !reply.model.trim()) return fail("<response>", "invalid_model", "effective model must be nonempty");
  return {
    ok: true,
    answer: Object.fromEntries(validated),
    usage: reply.usage as JevTransportReply["usage"],
    provider,
    model: reply.model as string,
    ...(typeof reply.mode === "string" ? { mode: reply.mode } : {}),
  };
}

