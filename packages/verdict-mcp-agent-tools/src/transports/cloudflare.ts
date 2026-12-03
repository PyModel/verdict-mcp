import type { BuiltinDriver } from "../types.js";
import { fetchBounded, isRecord, parseJsonSafe, readUsage } from "./http.js";

export const cloudflare: BuiltinDriver = {
  name: "cloudflare",
  isConfigured: (env) => Boolean((env.JEV_CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_TOKEN) && env.CLOUDFLARE_ACCOUNT_ID),
  assertConfigured(env) { if (!this.isConfigured(env)) throw new Error("a Cloudflare API token (CLOUDFLARE_API_TOKEN or JEV_CLOUDFLARE_API_TOKEN) and CLOUDFLARE_ACCOUNT_ID are not both set."); },
  create(env) {
    this.assertConfigured(env);
    const token = env.JEV_CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_TOKEN;
    const url = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID!}/ai/run`;
    return {
      name: this.name,
      async ask({ state, questions, model, signal }) {
        const slug = model.startsWith("typesafe/") ? model : `typesafe/${model === "jev-latest" ? "jev" : model}`;
        let res;
        try {
          res = await fetchBounded(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: slug, input: { state, questions } }) }, signal);
        } catch {
          if (signal.aborted) throw signal.reason;
          throw new Error("Cloudflare AI run HTTP unavailable (network error; 0 response bytes)");
        }
        const fail = (why: string, status?: number) => Object.assign(new Error(`Cloudflare AI run HTTP ${res.response.status} (${why}; ${res.byteLength} response bytes)`), status ? { status } : {});
        if (!res.response.ok) throw fail("request failed", res.response.status);
        const body = parseJsonSafe(res.text);
        if (!isRecord(body)) throw fail("invalid envelope");
        if (body.success === false) throw fail("API unsuccessful");
        const outer = isRecord(body.result) ? body.result : undefined;
        if (outer && typeof outer.state === "string" && outer.state !== "Completed") throw fail("non-Completed state");
        const payload = (isRecord(outer?.result) ? outer.result : outer) ?? body;
        return { answers: payload.answers, usage: readUsage(payload.usage, `Cloudflare AI run HTTP ${res.response.status}`), model: (payload.model ?? slug) as string };
      },
    };
  },
};
