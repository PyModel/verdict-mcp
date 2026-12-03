import type { BuiltinDriver } from "../types.js";
import { fetchBounded, isRecord, parseJsonSafe, readUsage } from "./http.js";

const TITLE = "verdict-mcp";
const LATEST = "~typesafe/jev-latest";

export const openrouterJevModel = (model: string): string =>
  model === "jev-latest" || model === "typesafe/jev-latest" || model === LATEST ? LATEST : model.startsWith("typesafe/") ? model : `typesafe/${model}`;

export const openrouter: BuiltinDriver = {
  name: "openrouter",
  isConfigured: (env) => /^sk-or-/.test(env.OPENROUTER_API_KEY ?? ""),
  assertConfigured(env) { if (!this.isConfigured(env)) throw new Error("OPENROUTER_API_KEY is not set or not an sk-or- key."); },
  create(env) {
    this.assertConfigured(env);
    const key = env.OPENROUTER_API_KEY!;
    return {
      name: this.name,
      async ask({ state, questions, model, signal }) {
        const slug = openrouterJevModel(model);
        let res;
        try {
          res = await fetchBounded("https://openrouter.ai/api/alpha/decisions", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Title": TITLE, "X-OpenRouter-Title": TITLE }, body: JSON.stringify({ model: slug, state, questions }) }, signal);
        } catch {
          if (signal.aborted) throw signal.reason;
          throw new Error("OpenRouter decisions API HTTP unavailable (network error; 0 response bytes)");
        }
        if (!res.response.ok) throw Object.assign(new Error(`OpenRouter decisions API HTTP ${res.response.status} (request failed; ${res.byteLength} response bytes)`), { status: res.response.status });
        const body = parseJsonSafe(res.text);
        if (!isRecord(body)) throw new Error(`OpenRouter decisions API HTTP ${res.response.status} (invalid envelope; ${res.byteLength} response bytes)`);
        return { answers: body.answers, usage: readUsage(body.usage, `OpenRouter decisions API HTTP ${res.response.status}`), model: (Object.hasOwn(body, "model") ? body.model : slug) as string };
      },
    };
  },
};
