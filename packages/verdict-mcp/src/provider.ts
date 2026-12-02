import { imageSupportError, resolveTransport } from "@pymodel/verdict-mcp-agent-tools";
import { isRecord } from "./lib.js";

export interface JevReply {
  answers: Record<string, unknown>;
  usage: { input_tokens: number; output_tokens: number; mode?: string };
  provider: string;
  model: string;
}

export async function askJev(
  state: unknown,
  questions: Record<string, unknown>,
  model: string,
  signal: AbortSignal | undefined,
  images: readonly string[] = [],
  client?: string,
  mode?: "isolated",
): Promise<JevReply> {
  const transport = resolveTransport(process.env);
  const unsupported = imageSupportError(transport, images);
  if (unsupported) throw new Error(unsupported);
  const reply = await transport.ask({
    state,
    questions,
    model,
    signal: signal ?? new AbortController().signal,
    ...(images.length ? { images } : {}),
    ...(client ? { client } : {}),
    ...(mode ? { mode } : {}),
  });
  if (!isRecord(reply.answers)) {
    throw new Error(`Jev provider ${transport.name} returned a response without an answers object`);
  }
  return {
    answers: reply.answers,
    usage: typeof reply.mode === "string" ? { ...reply.usage, mode: reply.mode } : reply.usage,
    provider: transport.name,
    model: reply.model,
  };
}
