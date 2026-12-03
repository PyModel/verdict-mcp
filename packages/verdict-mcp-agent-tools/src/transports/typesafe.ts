import type { BuiltinDriver } from "../types.js";
import { fetchBounded, isRecord, parseJsonSafe, readUsage } from "./http.js";

export const typesafe: BuiltinDriver = {
  name: "typesafe",
  isConfigured: (env) => Boolean(env.TYPESAFE_API_KEY),
  assertConfigured(env) { if (!this.isConfigured(env)) throw new Error("TYPESAFE_API_KEY is not set."); },
  create(env) {
    this.assertConfigured(env);
    const key = env.TYPESAFE_API_KEY!;
    const url = `${(env.TYPESAFE_BASE_URL || "https://api.typesafe.ai").replace(/\/$/, "")}/v1/systemone`;
    return {
      name: this.name,
      async ask({ state, questions, model, signal }) {
        let res;
        try {
          res = await fetchBounded(url, { method: "POST", headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify({ state, questions, model }) }, signal, { maxAttempts: 3, baseDelayMs: 250, maxDelayMs: 5_000, jitter: "additive", honorRetryAfter: true });
        } catch {
          if (signal.aborted) throw signal.reason;
          throw new Error("TypeSafe API request failed");
        }
        if (!res.response.ok) throw Object.assign(new Error(`TypeSafe API HTTP ${res.response.status} (response omitted)`), { status: res.response.status });
        const parsed = parseJsonSafe(res.text);
        if (!isRecord(parsed)) throw new Error("TypeSafe API request failed");
        return { answers: parsed.answers, usage: readUsage(parsed.usage, "TypeSafe API"), model: (Object.hasOwn(parsed, "model") ? parsed.model : model) as string };
      },
    };
  },
};
