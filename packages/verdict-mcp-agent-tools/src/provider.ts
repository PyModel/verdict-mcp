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

