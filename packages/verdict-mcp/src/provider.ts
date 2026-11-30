// The raw transport is deliberate: the library's ask() facade rejects a whole
// batch when one answer fails its stricter per-question checks, while these
// tools fail closed per judgment and keep valid siblings.
import { resolveTransport } from "@pymodel/verdict-mcp-agent-tools";
import { isRecord } from "./lib.js";

export interface JevReply {
  answers: Record<string, any>;
  usage: { input_tokens: number; output_tokens: number };
  provider: string;
  model: string;
}

export async function askJev(
  state: unknown,
  questions: Record<string, unknown>,
  model: string,
  signal?: AbortSignal,
): Promise<JevReply> {
  const transport = resolveTransport(process.env);
  const reply = await transport.ask({
    state,
    questions,
    model,
    signal: signal ?? new AbortController().signal,
  });
  return {
    answers: (isRecord(reply.answers) ? reply.answers : {}) as Record<string, any>,
    usage: reply.usage,
    provider: transport.name,
    model: reply.model,
  };
}
