import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, openrouterJevModel, resolveTransport } from "../dist/index.js";
import { typesafe } from "../dist/transports/typesafe.js";
import { openrouter } from "../dist/transports/openrouter.js";
import { cloudflare } from "../dist/transports/cloudflare.js";
import { createVercelDriver, adaptVercelAnswers } from "../dist/transports/vercel.js";

const askJev = (transport, input) => ask(input, { transport });
const rejected = (result, code, pattern) => {
  assert.equal(result.ok, false);
  assert.equal(result.code, code);
  assert.match(result.message, pattern);
  assert.doesNotMatch(result.message, /body-secret|ts-secret|sk-or-secret|high-secret|low-secret|ai-secret/);
};

const signal = new AbortController().signal;
const questions = { item: { type: "choice", criteria: { alpha: "A", beta: "B" } }, yes: { type: "noul" } };
const answers = { item: { type: "choice", choice: "beta", probabilities: { alpha: 0.2, beta: 0.8 } }, yes: { type: "noul", noul: 0.7 } };
const input = { state: { title: "Example" }, questions, model: "jev-latest", signal };
const usage = { input_tokens: 13, output_tokens: 3 };
const carrier = (override = {}) => ({ name: "local", ask: async () => ({ answers, usage, model: "effective", ...override }) });

async function withFetch(fn, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  try { return await run(); } finally { globalThis.fetch = original; }
}

