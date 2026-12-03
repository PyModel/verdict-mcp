import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  ask,
  checkChoice,
  checkNoul,
  checkScore,
  choice,
  noul,
  readChoice,
  readDistribution,
  readInputTooLarge,
  readNoul,
  readScore,
  resolveTransport,
} from "../dist/index.js";
import { adaptVercelAnswers } from "../dist/transports/vercel.js";

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

function randomSimplex(rng, n) {
  const weights = Array.from({ length: n }, () => Math.max(1e-6, -Math.log(Math.max(1e-9, rng()))));
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / sum);
}

function maxSumDrift(nonzero) {
  return Math.min(0.05, Math.max(0.01, 0.005 * nonzero));
}

async function withServer(handler, fn) {
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

test("property [f37c4a1]: malformed questions always fail before any transport call", async () => {
  const rng = makeRng(101);
  const badShapes = [
    null,
    undefined,
    "str",
    42,
    [],
    { q: null },
    { q: "not-an-object" },
    { q: [] },
    { q: { type: "unknown", instructions: "x" } },
    { q: { type: "choice", instructions: "x" } },
    { q: { type: "choice", instructions: "x", criteria: null } },
    { q: { type: "choice", instructions: "x", criteria: [] } },
    { q: { type: "choice", instructions: "x", criteria: {} } },
    { q: { type: "score", instructions: "x", criteria: [] } },
    { q: { type: "score", instructions: "x", criteria: {} } },
  ];
  let calls = 0;
  const transport = {
    name: "stub",
    ask: async () => {
      calls++;
      return { answers: {}, usage: { input_tokens: 1, output_tokens: 1 }, model: "stub" };
    },
  };
  const signal = new AbortController().signal;
  for (let i = 0; i < 200; i++) {
    const base = badShapes[i % badShapes.length];
    const questions = i < badShapes.length
      ? base
      : { ok: noul("good"), bad: { type: rng() < 0.5 ? "choice" : "score", instructions: "x", criteria: rng() < 0.5 ? {} : [] } };
    const result = await ask({ state: { i }, questions, model: "jev-latest", signal }, { transport });
    assert.equal(result.ok, false);
    assert.ok(result.code === "invalid_criteria" || result.code === "malformed_answer");
    assert.equal(calls, 0);
  }
});

test("property [cd94f31 + INV-04]: inferred scores always clamp to [low, high] without mutating probabilities", () => {
  const rng = makeRng(202);
  for (let trial = 0; trial < 300; trial++) {
    const count = randInt(rng, 2, 12);
    const start = randInt(rng, -5, 5);
    const levels = [];
    let cursor = start;
    for (let i = 0; i < count; i++) {
      cursor += i === 0 ? 0 : randInt(rng, 1, 5);
      levels.push(String(cursor));
    }
    const base = randomSimplex(rng, count);
    const nonzero = base.filter((p) => p > 0).length;
    const drift = (rng() * 2 - 1) * (maxSumDrift(nonzero) * 0.9);
    const targetSum = 1 + drift;
    const probabilities = Object.fromEntries(levels.map((k, i) => [k, base[i] * targetSum]));
    const snapshot = { ...probabilities };
    const checked = checkScore({ probabilities, confidence: rng() }, levels);
    assert.equal(checked.ok, true, `trial ${trial} failed: ${checked.ok ? "" : checked.reason}`);
    const lo = Number(levels[0]);
    const hi = Number(levels[levels.length - 1]);
    assert.equal(Number.isFinite(checked.score), true);
    assert.ok(checked.score >= lo && checked.score <= hi, `score ${checked.score} outside [${lo}, ${hi}]`);
    assert.deepEqual(checked.probabilities, snapshot);
  }
});

test("property [cd94f31 + INV-04]: score accepts clamped mean or discrete median and rejects distant values", () => {
  const rng = makeRng(303);
  for (let trial = 0; trial < 300; trial++) {
    const count = randInt(rng, 2, 10);
    const levels = Array.from({ length: count }, (_, i) => String(i * 2 - 2));
    const probs = randomSimplex(rng, count);
    const probabilities = Object.fromEntries(levels.map((k, i) => [k, probs[i]]));
    const numeric = levels.map(Number);
    const lo = numeric[0];
    const hi = numeric[numeric.length - 1];
    const expected = Math.min(hi, Math.max(lo, numeric.reduce((s, n, i) => s + n * probs[i], 0)));
    let mass = 0;
    let median = hi;
    let reached = false;
    for (let i = 0; i < numeric.length; i++) {
      mass += probs[i];
      if (mass >= 0.5) {
        median = numeric[i];
        reached = true;
        break;
      }
    }
    assert.equal(reached, true);
    assert.ok(median >= lo && median <= hi);

    const meanJitter = Math.min(hi, Math.max(lo, expected + (rng() * 2 - 1) * 0.015));
    assert.equal(checkScore({ score: meanJitter, probabilities }, levels).ok, true);
    assert.equal(checkScore({ score: median, probabilities }, levels).ok, true);

    const farScore = hi + 0.5;
    const rejected = checkScore({ score: farScore, probabilities }, levels);
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, "invalid_choice");
  }
});

test("property [CE-1]: checkScore rejects empty, blank, or non-numeric levels and never yields NaN", () => {
  const badLevelSets = [
    [],
    ["a"],
    ["NaN"],
    ["Infinity"],
    ["-Infinity"],
    ["0", "not_a_number"],
    [""],
    [" "],
    ["\t"],
    ["0", "1", "NaN"],
  ];
  for (const levels of badLevelSets) {
    const probs = Object.fromEntries(levels.map((k) => [k, levels.length ? 1 / levels.length : 1]));
    for (const candidate of [{ probabilities: probs }, { score: 0, probabilities: probs }, { score: Number.NaN, probabilities: probs }]) {
      const checked = checkScore(candidate, levels);
      assert.equal(checked.ok, false);
      assert.equal(readScore(candidate, levels), null);
    }
  }
});

test("property [cd94f31 + INV-01 + INV-02]: exact-key bijection, reserved keys, argmax tolerance, noul inference, confidence clamp", () => {
  const rng = makeRng(404);
  const reserved = ["__proto__", "constructor", "toString", "valueOf", "hasOwnProperty"];

  assert.equal(checkChoice({ probabilities: {} }, []).ok, false);
  assert.equal(readChoice({ probabilities: {} }, []), null);

  for (let trial = 0; trial < 200; trial++) {
    const k = randInt(rng, 2, 14);
    const keys = Array.from({ length: k }, (_, i) => (i < reserved.length && rng() < 0.35 ? reserved[i] : `opt_${i}`));
    const uniqueKeys = [...new Set(keys)];
    if (uniqueKeys.length < 2) uniqueKeys.push("fallback_opt");

    const probsArr = randomSimplex(rng, uniqueKeys.length);
    const probs = Object.create(null);
    uniqueKeys.forEach((key, i) => { probs[key] = probsArr[i]; });

    const dist = readDistribution(probs, uniqueKeys);
    assert.equal(dist.ok, true);

    const extra = Object.assign(Object.create(null), probs, { extra_key: 0 });
    assert.equal(readDistribution(extra, uniqueKeys).ok, false);

    const missing = Object.assign(Object.create(null), probs);
    delete missing[uniqueKeys[0]];
    assert.equal(readDistribution(missing, uniqueKeys).ok, false);

    const inherited = Object.create({ [uniqueKeys[0]]: probs[uniqueKeys[0]] });
    for (let i = 1; i < uniqueKeys.length; i++) inherited[uniqueKeys[i]] = probs[uniqueKeys[i]];
    assert.equal(readDistribution(inherited, uniqueKeys).ok, false);

    const inferred = checkChoice({ probabilities: probs }, uniqueKeys);
    assert.equal(inferred.ok, true);
    const maxP = Math.max(...uniqueKeys.map((key) => probs[key]));
    assert.ok(probs[inferred.choice] >= maxP - 1e-12);

    const nearKeys = uniqueKeys.filter((key) => probs[key] >= maxP - 0.009);
    for (const nk of nearKeys) {
      const res = checkChoice({ choice: nk, probabilities: probs }, uniqueKeys);
      assert.equal(res.ok, true);
      assert.equal(res.choice, nk);
    }

    const farKeys = uniqueKeys.filter((key) => probs[key] < maxP - 0.015);
    for (const fk of farKeys) {
      const res = checkChoice({ choice: fk, probabilities: probs }, uniqueKeys);
      assert.equal(res.ok, false);
      assert.equal(res.code, "invalid_choice");
    }

    for (const badConf of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY, "0.5"]) {
      const rChoice = readChoice({ choice: inferred.choice, probabilities: probs, confidence: badConf }, uniqueKeys);
      assert.ok(rChoice !== null);
      assert.equal(rChoice.confidence, null);
    }

    const p = rng();
    const noulChecked = checkNoul({ probabilities: { true: p, false: 1 - p }, confidence: 2 });
    assert.equal(noulChecked.ok, true);
    assert.ok(Math.abs(noulChecked.noul - p) < 1e-12);
    const noulRead = readNoul({ probabilities: { true: p, false: 1 - p }, confidence: 2 });
    assert.ok(noulRead !== null && Math.abs(noulRead - p) < 1e-12);
    assert.equal(checkNoul({ noul: 1.01 }).ok, false);
    assert.equal(checkNoul({ noul: -0.01 }).ok, false);
    assert.equal(checkNoul({ noul: Number.NaN }).ok, false);
  }
});

test("property [cd94f31]: rounding-aware sum tolerance scales linearly and caps at 0.05", () => {
  const rng = makeRng(505);
  for (let trial = 0; trial < 200; trial++) {
    const n = randInt(rng, 1, 50);
    const keys = Array.from({ length: n }, (_, i) => `k${i}`);
    const base = randomSimplex(rng, n);
    const tol = maxSumDrift(n);
    const sign = rng() < 0.5 ? 1 : -1;

    const withinFactor = 1 + sign * (tol - 1e-4);
    const within = Object.fromEntries(keys.map((k, i) => [k, base[i] * withinFactor]));
    if (Object.values(within).every((v) => v >= 0 && v <= 1)) {
      assert.equal(readDistribution(within, keys).ok, true);
    }

    const outsideFactor = 1 + sign * (tol + 2e-4);
    const outside = Object.fromEntries(keys.map((k, i) => [k, base[i] * outsideFactor]));
    if (Object.values(outside).every((v) => v >= 0 && v <= 1)) {
      const res = readDistribution(outside, keys);
      assert.equal(res.ok, false);
      assert.equal(res.code, "invalid_distribution");
    }
  }
});

test("property [cd94f31]: input_too_large never retries and never leaks server body secrets", async () => {
  const rng = makeRng(606);
  const signal = new AbortController().signal;
  for (let trial = 0; trial < 15; trial++) {
    const tokens = randInt(rng, 4097, 200_000);
    const limit = randInt(rng, 512, tokens - 1);
    const secret = `sk-secret-${trial}-${randInt(rng, 1000, 9999)}`;
    const payloads = [
      { error: { message: `input (${tokens} tokens) is too large to process. increase the physical batch size (current batch size: ${limit}) ${secret}` } },
      { error: { message: `request (${tokens} tokens) exceeds the available context size (${limit} tokens) ${secret}` } },
      { error: { type: "exceed_context_size_error", n_prompt_tokens: tokens, n_ctx: limit, secret } },
    ];
    const obj = payloads[trial % payloads.length];
    assert.deepEqual(readInputTooLarge(obj), { tokens, limit });

    let attempts = 0;
    await withServer((req, res) => {
      attempts++;
      req.resume();
      req.on("end", () => {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify(obj));
      });
    }, async (base) => {
      const transport = resolveTransport({ JEV_API_BASE_URL: `${base}/v1/decisions` });
      const res = await ask({ state: { trial }, questions: { q: noul("ok?") }, model: "jev-latest", signal }, { transport });
      assert.equal(attempts, 1);
      assert.equal(res.ok, false);
      assert.equal(res.code, "input_too_large");
      assert.equal(res.message.includes(String(tokens)), true);
      assert.equal(res.message.includes(String(limit)), true);
      assert.equal(res.message.includes(secret), false);
    });
  }
});

test("property [cd94f31]: oversize retryable 503 retries while oversize 200 aborts on attempt 1", async () => {
  const oversize = "x".repeat(1_200_000);
  const signal = new AbortController().signal;
  let attempts503 = 0;
  await withServer((req, res) => {
    attempts503++;
    req.resume();
    req.on("end", () => {
      if (attempts503 === 1) {
        res.writeHead(503, { "content-type": "text/plain", "retry-after": "0" });
        res.end(oversize);
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ answers: { q: { noul: 0.9, probabilities: { true: 0.9, false: 0.1 } } }, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  }, async (base) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: `${base}/v1/decisions` });
    const res = await ask({ state: {}, questions: { q: noul("ok?") }, model: "jev-latest", signal }, { transport });
    assert.equal(attempts503, 2);
    assert.equal(res.ok, true);
  });

  let attempts200 = 0;
  await withServer((req, res) => {
    attempts200++;
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(oversize);
    });
  }, async (base) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: `${base}/v1/decisions` });
    const res = await ask({ state: {}, questions: { q: noul("ok?") }, model: "jev-latest", signal }, { transport });
    assert.equal(attempts200, 1);
    assert.equal(res.ok, false);
  });
});

test("property [CE-10 / S5 + F3]: OpenRouter, Cloudflare, and Vercel propagate 429/503 statuses, cap 1 MB bodies, and redact secrets", async () => {
  const configs = [
    { name: "openrouter", env: { JEV_PROVIDER: "openrouter", OPENROUTER_API_KEY: "sk-or-v1-secret-token" } },
    { name: "cloudflare", env: { JEV_PROVIDER: "cloudflare", CLOUDFLARE_API_TOKEN: "cf-secret-token", CLOUDFLARE_ACCOUNT_ID: "acct-1" } },
    { name: "vercel", env: { JEV_PROVIDER: "vercel", AI_GATEWAY_API_KEY: "vc-secret-token" } },
  ];
  const signal = new AbortController().signal;
  const origFetch = globalThis.fetch;
  try {
    for (const cfg of configs) {
      const transport = resolveTransport(cfg.env);
      for (const [status, expectedCode] of [[429, "rate_limited"], [503, "unavailable"]]) {
        const secretBody = `upstream failure body containing TOP_SECRET_LEAK_${cfg.name}_${status}`;
        globalThis.fetch = async () => new Response(secretBody, { status, headers: { "retry-after": "0" } });
        const res = await ask({ state: {}, questions: { q: choice("pick", { a: null, b: null }) }, model: "jev-latest", signal }, { transport });
        assert.equal(res.ok, false);
        assert.equal(res.code, expectedCode, `${cfg.name} HTTP ${status} mapped to ${res.code}`);
        assert.equal(res.message.includes("TOP_SECRET_LEAK"), false);
      }

      const bigBody = "a".repeat(1_200_000);
      globalThis.fetch = async () => new Response(bigBody, { status: 200, headers: { "content-type": "application/json" } });
      const capped = await ask({ state: {}, questions: { q: choice("pick", { a: null, b: null }) }, model: "jev-latest", signal }, { transport });
      assert.equal(capped.ok, false);
      assert.equal(capped.message.includes("aaaa"), false);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("property [CE-21]: adaptVercelAnswers rejects non-object confidence metadata and prototype properties", () => {
  const rng = makeRng(909);
  const badConfValues = ["corrupt", "0.95", 123, true, false, null, undefined, [0.9, 0.8], Object.create({ "0": 0.99, q: 0.88 })];
  const ids = ["0", "1", "q", "constructor", "toString"];
  for (let trial = 0; trial < 200; trial++) {
    const bad = badConfValues[trial % badConfValues.length];
    const id = ids[randInt(rng, 0, ids.length - 1)];
    const answers = Object.assign(Object.create(null), {
      [id]: trial % 2 === 0
        ? { type: "choice", choice: "a", probabilities: { a: 0.9, b: 0.1 } }
        : { type: "score", score: 2, probabilities: { "0": 0.05, "1": 0.05, "2": 0.9 } },
    });
    const adapted = adaptVercelAnswers(answers, { typesafe: { confidence: bad } });
    assert.equal(adapted[id].confidence, null, `trial ${trial} leaked confidence ${String(adapted[id].confidence)}`);
  }
  const good = adaptVercelAnswers(
    { "0": { type: "choice", choice: "a", probabilities: { a: 0.9, b: 0.1 } }, q: { type: "score", score: 1, probabilities: { "0": 0.1, "1": 0.8, "2": 0.1 } } },
    { typesafe: { confidence: { "0": 0.91, q: 0.77 } } },
  );
  assert.equal(good["0"].confidence, 0.91);
  assert.equal(good.q.confidence, 0.77);
});
