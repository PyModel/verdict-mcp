import type { BuiltinDriver } from "../types.js";

const TITLE = "verdict-mcp";
const LATEST = "~typesafe/jev-latest";

/** Map a Jev model name to OpenRouter's Decisions API model ID. */
export function openrouterJevModel(model: string): string {
  if (model === "jev-latest" || model === "typesafe/jev-latest" || model === LATEST) return LATEST;
  return model.startsWith("typesafe/") ? model : `typesafe/${model}`;
}

export const openrouter: BuiltinDriver = {
  name: "openrouter",
  isConfigured: (env) => /^sk-or-/.test(env.OPENROUTER_API_KEY ?? ""),
  assertConfigured(env) {
    if (!this.isConfigured(env)) throw new Error("OPENROUTER_API_KEY is not set or not an sk-or- key.");
  },
  create(env) {
    this.assertConfigured(env);
    const key = env.OPENROUTER_API_KEY!;
    return {
      name: this.name,
      async ask({ state, questions, model, signal }) {
        const slug = openrouterJevModel(model);
        const response = await fetch("https://openrouter.ai/api/alpha/decisions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
            "X-Title": TITLE,
            "X-OpenRouter-Title": TITLE,
          },
          body: JSON.stringify({ model: slug, state, questions }),
          signal,
        }).catch(() => {
          if (signal.aborted) throw signal.reason;
