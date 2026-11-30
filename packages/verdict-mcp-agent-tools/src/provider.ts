import { local } from "./transports/local.js";
import { typesafe } from "./transports/typesafe.js";
import { openrouter } from "./transports/openrouter.js";
import { cloudflare } from "./transports/cloudflare.js";
import { vercel } from "./transports/vercel.js";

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

/** Configuration failures are returned verbatim; every other exception is redacted. */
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

const ROUNDING_STEP = 0.005; // worst-case error of one probability rounded to two decimals
const MAX_SUM_DRIFT = 0.05;

function distribution(value: unknown, keys: string[]): { ok: true; probabilities: Record<string, number> } | { ok: false; reason: string } {
  if (!record(value) || Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) {
    return { ok: false, reason: "distribution must contain exactly the criteria keys" };
  }
  let sum = 0;
  const entries: [string, number][] = [];
  for (const key of keys) {
    const probability = value[key];
    if (typeof probability !== "number" || !Number.isFinite(probability) || probability < 0 || probability > 1) {
      return { ok: false, reason: "distribution must contain finite probabilities in [0,1]" };
    }
    entries.push([key, probability]);
    sum += probability as number;
  }
  // Upstream distributions are rounded to two decimals, so each nonzero entry
  // can be off by up to 0.005 and the drift grows with how many options carry
  // weight (a results page with 8 live options can legitimately sum to 0.98).
  // Permit that rounding drift (never less than one percent, never more than
  // five, so garbage still fails). The epsilon keeps an exact 1.01 from
  // failing on IEEE-754.
  const nonzero = entries.filter(([, probability]) => probability > 0).length;
  const tolerance = Math.min(MAX_SUM_DRIFT, Math.max(0.01, ROUNDING_STEP * nonzero)) + 1e-9;
  if (Math.abs(sum - 1) > tolerance) return { ok: false, reason: "distribution must sum to approximately 1" };
  return { ok: true, probabilities: Object.fromEntries(entries) };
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
  // Injected transport names are untrusted and never included in error text.
  const provider = typeof transport.name === "string" && (providerNames.has(transport.name) )
    ? transport.name : "unknown";
  let reply: JevTransportReply;
  try {
    reply = await transport.ask(input);
  } catch (error) {
    // Transports may attach a numeric `status` to HTTP failures; classify it
    // for callers. The read itself is guarded — an injected transport whose
    // error throws from a status getter must not break the non-throwing
    // contract — and the status is a number, never a response body.
    let status: unknown;
    try {
      status = (error as { status?: unknown } | null | undefined)?.status;
    } catch {
      status = undefined;
    }
    const httpStatus = typeof status === "number" && Number.isInteger(status) && status >= 100 && status < 600 ? status : undefined;
    if (httpStatus === 429) return { ok: false, code: "rate_limited", message: `Jev provider ${provider}: rate limited (HTTP 429)` };
    if (httpStatus !== undefined && httpStatus >= 500) return { ok: false, code: "unavailable", message: `Jev provider ${provider}: unavailable (HTTP ${httpStatus})` };
    if (httpStatus !== undefined) return { ok: false, code: "request_failed", message: `Jev provider ${provider}: request failed (HTTP ${httpStatus})` };
    return { ok: false, code: "request_failed", message: `Jev provider ${provider}: request failed` };
  }
  const fail = (id: string, code: RejectionCode, reason: string): AskResult => ({ ok: false, code, message: `Jev provider ${provider} question ${id}: ${reason}` });
  if (!record(input.questions)) return fail("<response>", "invalid_criteria", "questions must be an object");
  if (!record(reply) || !record(reply.answers)) return fail("<response>", "malformed_answer", "answers must be an object");
  const answers = reply.answers as Record<string, unknown>;
