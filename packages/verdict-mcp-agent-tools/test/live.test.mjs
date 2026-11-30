import assert from "node:assert/strict";
import { test } from "node:test";
import { ask } from "../dist/index.js";

test("one real local judgment", { skip: !process.env.JEV_API_BASE_URL }, async () => {
  const result = await ask({
    state: "A customer requests a refund for a duplicate charge.",
    questions: { refund: { type: "noul", instructions: "Does the customer ask for a refund?" } },
    model: "jev-latest",
    signal: AbortSignal.timeout(30_000),
  }, {
    env: {
      JEV_API_BASE_URL: process.env.JEV_API_BASE_URL,
      ...(process.env.JEV_API_KEY ? { JEV_API_KEY: process.env.JEV_API_KEY } : {}),
    },
  });
  assert.equal(result.ok, true, result.ok ? "" : `${result.code}: ${result.message}`);
  assert.ok(result.usage.input_tokens > 0, "a live judgment should report input usage");
});
