import type { BuiltinDriver } from "../types.js";

export const cloudflare: BuiltinDriver = {
  name: "cloudflare",
  isConfigured: (env) => Boolean((env.JEV_CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_TOKEN) && env.CLOUDFLARE_ACCOUNT_ID),
  assertConfigured(env) {
    if (!this.isConfigured(env)) throw new Error("a Cloudflare API token (CLOUDFLARE_API_TOKEN or JEV_CLOUDFLARE_API_TOKEN) and CLOUDFLARE_ACCOUNT_ID are not both set.");
  },
  create(env) {
    this.assertConfigured(env);
    const token = env.JEV_CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_TOKEN;
    const account = env.CLOUDFLARE_ACCOUNT_ID!;
    return {
      name: this.name,
      async ask({ state, questions, model, signal }) {
        const slug = model.startsWith("typesafe/") ? model : `typesafe/${model === "jev-latest" ? "jev" : model}`;
        const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: slug, input: { state, questions } }),
          signal,
        }).catch(() => {
          if (signal.aborted) throw signal.reason;
          throw new Error("Cloudflare AI run HTTP unavailable (network error; 0 response bytes)");
        });
        const raw = await response.text().catch(() => {
          if (signal.aborted) throw signal.reason;
          throw new Error(`Cloudflare AI run HTTP ${response.status} (body read error; 0 response bytes)`);
        });
        const bytes = Buffer.byteLength(raw);
