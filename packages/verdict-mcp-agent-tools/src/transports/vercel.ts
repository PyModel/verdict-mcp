import type { BuiltinDriver } from "../types.js";

type Evaluation = (args: { apiKey: string; model: string; state: unknown; questions: Record<string, unknown>; signal: AbortSignal; providerOptions?: { gateway: { zeroDataRetention: true } } }) => Promise<any>;

function zeroDataRetention(value: string | undefined): boolean {
  if (value === undefined || value === "" || /^(0|false)$/i.test(value)) return false;
  if (/^(1|true)$/i.test(value)) return true;
  throw new Error("JEV_VERCEL_ZERO_DATA_RETENTION must be unset, empty, 0, false, 1, or true.");
}

async function evaluate({ apiKey, model, state, questions, signal, providerOptions }: Parameters<Evaluation>[0]): Promise<any> {
  const response = await fetch("https://ai-gateway.vercel.sh/v4/ai/evaluation-model", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "ai-gateway-protocol-version": "0.0.1",
      "ai-gateway-auth-method": "api-key",
      "ai-evaluation-model-specification-version": "4",
      "ai-model-id": model,
    },
    body: JSON.stringify({ state, questions, ...(providerOptions ? { providerOptions } : {}) }),
    signal,
  });
  if (!response.ok) throw { statusCode: response.status };
  return response.json();
}

