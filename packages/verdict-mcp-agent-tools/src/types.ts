// Shared contracts for the transport layer. Kept separate from the registry so
// transports depend on stable types, not on the module that imports them.

export interface JevTransportInput {
  state: unknown;
  questions: Record<string, unknown>;
  model: string;
  signal: AbortSignal;
  images?: readonly string[];
}

export interface JevTransportReply {
  answers: unknown;
  usage: { input_tokens: number; output_tokens: number };
  model: string;
}

export interface JevTransport {
  readonly name: string;
  readonly supportsImages?: boolean;
  ask(input: JevTransportInput): Promise<JevTransportReply>;
}

export interface BuiltinDriver {
  readonly name: "local" | "typesafe" | "openrouter" | "cloudflare" | "vercel";
  isConfigured(env: Env): boolean;
  assertConfigured(env: Env): void;
  create(env: Env): JevTransport;
}

export type Env = Record<string, string | undefined>;

export type JevAnswer =
  | { type: "noul"; noul: number }
  | { type: "choice"; choice: string; probabilities: Record<string, number>; confidence: number | null }
  | { type: "score"; score: number; probabilities: Record<string, number>; confidence: number | null };

export type RejectionCode =
  | "request_failed"
  | "rate_limited"
  | "unavailable"
  | "configuration_error"
  | "malformed_answer"
  | "answer_id_mismatch"
  | "invalid_criteria"
  | "invalid_distribution"
  | "invalid_choice"
  | "invalid_noul"
  | "invalid_confidence"
  | "invalid_usage"
  | "invalid_model"
  | "images_unsupported";

export type AskResult =
  | { ok: true; answer: Record<string, JevAnswer>; usage: JevTransportReply["usage"]; model: string; provider: string }
  | { ok: false; code: RejectionCode; message: string };

export interface AskConfig {
  env?: Env;
  transport?: JevTransport;
}
