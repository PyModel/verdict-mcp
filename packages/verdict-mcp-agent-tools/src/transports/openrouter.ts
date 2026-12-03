import type { BuiltinDriver } from "../types.js";
import { isRecord, parseJsonSafe, postJson, readUsage } from "./http.js";

const TITLE = "verdict-mcp", LATEST = "~typesafe/jev-latest";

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
        const res = await postJson("https://openrouter.ai/api/alpha/decisions", { Authorization: `Bearer ${key}`, "X-Title": TITLE, "X-OpenRouter-Title": TITLE }, { model: slug, state, questions }, signal, "OpenRouter decisions API HTTP unavailable (network error; 0 response bytes)");
        if (!res.response.ok) throw Object.assign(new Error(`OpenRouter decisions API HTTP ${res.response.status} (request failed; ${res.byteLength} response bytes)`), { status: res.response.status });
        const body = parseJsonSafe(res.text);
        if (!isRecord(body)) throw new Error(`OpenRouter decisions API HTTP ${res.response.status} (invalid envelope; ${res.byteLength} response bytes)`);
        return { answers: body.answers, usage: readUsage(body.usage, `OpenRouter decisions API HTTP ${res.response.status}`), model: (Object.hasOwn(body, "model") ? body.model : slug) as string };
      },
    };
  },
};
