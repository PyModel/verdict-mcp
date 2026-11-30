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

