import type { BuiltinDriver } from "../types.js";
import { fetchBounded, isRecord, parseJsonSafe, readUsage } from "./http.js";

type Evaluation = (args: { apiKey: string; model: string; state: unknown; questions: Record<string, unknown>; signal: AbortSignal; providerOptions?: { gateway: { zeroDataRetention: true } } }) => Promise<any>;

function zeroDataRetention(v: string | undefined): boolean {
  if (!v || /^(0|false)$/i.test(v)) return false;
  if (/^(1|true)$/i.test(v)) return true;
  throw new Error("JEV_VERCEL_ZERO_DATA_RETENTION must be unset, empty, 0, false, 1, or true.");
}

async function evaluate({ apiKey, model, state, questions, signal, providerOptions }: Parameters<Evaluation>[0]): Promise<any> {
  const { response, text } = await fetchBounded(
    "https://ai-gateway.vercel.sh/v4/ai/evaluation-model",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "ai-gateway-protocol-version": "0.0.1", "ai-gateway-auth-method": "api-key", "ai-evaluation-model-specification-version": "4", "ai-model-id": model },
      body: JSON.stringify({ state, questions, ...(providerOptions ? { providerOptions } : {}) }),
    },
    signal,
  );
  if (!response.ok) throw { statusCode: response.status };
  const parsed = parseJsonSafe(text);
  if (!isRecord(parsed)) throw new Error("invalid JSON");
  return parsed;
}

export function createVercelDriver(evaluateRequest: Evaluation = evaluate): BuiltinDriver {
  return {
    name: "vercel",
    isConfigured: (env) => Boolean(env.AI_GATEWAY_API_KEY),
    assertConfigured(env) { if (!this.isConfigured(env)) throw new Error("AI_GATEWAY_API_KEY is not set."); },
    create(env) {
      this.assertConfigured(env);
      const key = env.AI_GATEWAY_API_KEY!;
      const providerOptions = zeroDataRetention(env.JEV_VERCEL_ZERO_DATA_RETENTION) ? { gateway: { zeroDataRetention: true as const } } : undefined;
      return {
        name: this.name,
        async ask({ state, questions, model, signal }) {
          const adapted = Object.fromEntries(Object.entries(questions).map(([id, q]) => {
            const { type, instructions, criteria } = q as { type: string; instructions?: unknown; criteria?: unknown };
            return [id, { type: type === "noul" ? "boolean" : type, instructions, criteria }];
          }));
          const effective = model.startsWith("typesafe-ai/") ? model : "typesafe-ai/jev";
          let result: any;
          try { result = await evaluateRequest({ apiKey: key, model: effective, state, questions: adapted, signal, ...(providerOptions ? { providerOptions } : {}) }); }
          catch (error) {
            if (signal.aborted) throw signal.reason;
            const status = (error as { statusCode?: unknown } | null)?.statusCode;
            throw Object.assign(new Error(`Vercel AI Gateway ${typeof status === "number" ? `HTTP ${status}` : "request failed"} (response omitted)`), typeof status === "number" ? { status } : {});
          }
          return { answers: adaptVercelAnswers(result.answers, result.providerMetadata), usage: readUsage(result.usage, "Vercel AI Gateway", ["inputTokens", "outputTokens"]), model: effective };
        },
      };
    },
  };
}

export function adaptVercelAnswers(answers: unknown, metadata: unknown): unknown {
  if (!isRecord(answers)) return answers;
  const conf = (metadata as any)?.typesafe?.confidence ?? {};
  return Object.fromEntries(Object.entries(answers).map(([id, answer]) => {
    const v = answer as any, confidence = Object.hasOwn(conf, id) ? conf[id] ?? null : null;
    if (v?.type === "boolean") return [id, { type: "noul", noul: v.probability }];
    if (v?.type === "choice") return [id, { type: "choice", choice: v.choice, probabilities: v.probabilities, confidence }];
    if (v?.type === "score") return [id, { type: "score", score: v.score, probabilities: v.probabilities, confidence }];
    return [id, answer];
  }));
}

export const vercel = createVercelDriver();
