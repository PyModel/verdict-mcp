import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, checkScore, readChoice, readInputTooLarge, readNoul, readScore } from "../dist/index.js";

const levels = ["0", "1", "2"];
const probabilities = { 0: 0.1, 1: 0.2, 2: 0.7 };

test("a score is accepted as the expected level or as the median level, the two shapes models return", () => {
  assert.equal(readScore({ type: "score", score: 1.6, probabilities }, levels)?.score, 1.6);
  assert.equal(readScore({ type: "score", score: 2, probabilities }, levels)?.score, 2);
  assert.ok(Math.abs(readScore({ type: "score", probabilities }, levels).score - 1.6) < 1e-12);
  assert.equal(readScore({ type: "score", score: 1, probabilities }, levels), null);
  assert.equal(readScore({ type: "score", probabilities: { 0: 0, 1: 0.01, 2: 1 } }, levels).score, 2);
  const rejected = checkScore({ type: "score", score: 1, probabilities }, levels);
  assert.deepEqual(rejected, { ok: false, code: "invalid_choice", reason: "score does not match its distribution" });
});

test("a noul given only as true and false probabilities reads as the probability of true", () => {
  assert.equal(readNoul({ type: "noul", probabilities: { true: 0.8, false: 0.2 } }), 0.8);
  assert.equal(readNoul({ type: "noul", probabilities: { true: 0.8, false: 0.5 } }), null);
  assert.equal(readNoul({ type: "noul", noul: 1.2, probabilities: { true: 0.8, false: 0.2 } }), null);
});

test("a choice without a choice field takes the most probable option, and a missing type is accepted", () => {
  assert.deepEqual(readChoice({ probabilities: { a: 0.3, b: 0.7 } }, ["a", "b"]), { choice: "b", probabilities: { a: 0.3, b: 0.7 }, confidence: null });
  assert.equal(readChoice({ type: "noul", choice: "b", probabilities: { a: 0.3, b: 0.7 } }, ["a", "b"]), null);
});

test("only the server's too-long-input errors are recognised, with their token counts", () => {
  assert.deepEqual(readInputTooLarge({ error: { code: 500, type: "server_error", message: "input (37399 tokens) is too large to process. increase the physical batch size (current batch size: 32768)" } }), { tokens: 37399, limit: 32768 });
  assert.deepEqual(readInputTooLarge({ error: { type: "exceed_context_size_error", message: "request (70000 tokens) exceeds the available context size (65536 tokens), try increasing it", n_prompt_tokens: 70000, n_ctx: 65536 } }), { tokens: 70000, limit: 65536 });
  assert.deepEqual(readInputTooLarge({ error: { message: "input (9000 tokens) is larger than the max context size (8192 tokens). skipping" } }), { tokens: 9000, limit: 8192 });
  assert.equal(readInputTooLarge({ error: { message: "the question and its options (40000 tokens) are too large to process. increase the batch size (current batch size: 32768)" } }), null);
  assert.equal(readInputTooLarge({ error: { message: "Loading model" } }), null);
  assert.equal(readInputTooLarge("input (1 tokens) is too large to process"), null);
});

test("a retryable error whose body is over the size limit is retried", async () => {
  const http = await import("node:http");
  let requests = 0;
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      requests += 1;
      if (requests === 1) {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("x".repeat(1_100_000));
        return;
      }
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "input (9000 tokens) is larger than the max context size (8192 tokens). skipping" } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1/decisions`;
    const result = await ask(
      { state: "long", questions: { q: { type: "noul", instructions: "?" } }, model: "jev-latest", signal: new AbortController().signal },
      { env: { JEV_API_BASE_URL: url, VERDICT_MCP_MAX_ATTEMPTS: "3" } },
    );
    assert.equal(requests, 2);
    assert.equal(result.code, "input_too_large");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a too-long input is not retried and reports both sizes without echoing the server body", async () => {
  const http = await import("node:http");
  let requests = 0;
  const server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      requests += 1;
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: 500, type: "server_error", message: "input (37399 tokens) is too large to process. increase the physical batch size (current batch size: 32768) body-secret" } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1/decisions`;
    const result = await ask(
      { state: "long", questions: { q: { type: "noul", instructions: "?" } }, model: "jev-latest", signal: new AbortController().signal },
      { env: { JEV_API_BASE_URL: url, VERDICT_MCP_MAX_ATTEMPTS: "3" } },
    );
    assert.equal(requests, 1);
    assert.equal(result.ok, false);
    assert.equal(result.code, "input_too_large");
    assert.match(result.message, /37399 tokens.*at most 32768 per request/);
    assert.ok(!result.message.includes("body-secret"));
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
