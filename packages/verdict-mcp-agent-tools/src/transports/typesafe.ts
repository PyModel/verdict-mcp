import type { BuiltinDriver } from "../types.js";
import { isRecord, parseJsonSafe, postJson, readUsage } from "./http.js";

export const typesafe: BuiltinDriver = {
  name: "typesafe",
  isConfigured: (env) => Boolean(env.TYPESAFE_API_KEY),
  assertConfigured(env) { if (!this.isConfigured(env)) throw new Error("TYPESAFE_API_KEY is not set."); },
  create(env) {
    this.assertConfigured(env);
    const key = env.TYPESAFE_API_KEY!, url = `${(env.TYPESAFE_BASE_URL || "https://api.typesafe.ai").replace(/\/$/, "")}/v1/systemone`;
    return {
      name: this.name,
      async ask({ state, questions, model, signal }) {
        const res = await postJson(url, { Authorization: `Bearer ${key}`, Accept: "application/json" }, { state, questions, model }, signal, "TypeSafe API request failed", { maxAttempts: 3, baseDelayMs: 250, maxDelayMs: 5_000, jitter: "additive", honorRetryAfter: true });
        if (!res.response.ok) throw Object.assign(new Error(`TypeSafe API HTTP ${res.response.status} (response omitted)`), { status: res.response.status });
        const parsed = parseJsonSafe(res.text);
        if (!isRecord(parsed)) throw new Error("TypeSafe API request failed");
        return { answers: parsed.answers, usage: readUsage(parsed.usage, "TypeSafe API"), model: (Object.hasOwn(parsed, "model") ? parsed.model : model) as string };
      },
    };
  },
};
