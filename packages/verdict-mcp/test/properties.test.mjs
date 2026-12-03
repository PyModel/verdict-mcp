import test from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { connect } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import {
  choiceMargin,
  claimAction,
  closeRegexWorkers,
  ensureUniqueIds,
  marginOf,
  MAX_REVIEW_DOC_CHARS,
  MAX_VERIFY_CLAIMS,
  MAX_VERIFY_MATRIX,
  rankCandidates,
  requireCompleteContext,
  reviewAction,
  reviewComposite,
  runRegexBatch,
  sanitizeId,
  screenRecommendation,
  worstAction,
} from "../dist/lib.js";
import { evaluateDecide } from "../dist/decide.js";
import { ImageInputError, loadImages, MAX_IMAGE_BYTES } from "../dist/images.js";
import { createVerdictRuntime, VERDICT_APP_URL } from "../dist/provider.js";
import { createServer } from "../dist/server.js";
import { serveHttp } from "../dist/http.js";
import { ShadowRunner, shadowAction } from "../dist/screen-side.js";
import { MAX_STDIN_BYTES, readStdinBounded, routeLocally } from "../examples/hook-gate.mjs";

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

function payload(result) {
  return JSON.parse(result.content[0].text);
}

async function withLocalServer(handler, fn) {
  const srv = createHttpServer(handler);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  try {
    return await fn(port);
  } finally {
    srv.closeAllConnections();
    await new Promise((r) => srv.close(r));
  }
}

async function withInMemoryServer(env, opts, fn) {
  const runtime = createVerdictRuntime(env, opts);
  const server = createServer({ runtime });
  const client = new Client({ name: "prop-client", version: "1.0.0" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  try {
    return await fn(client, runtime);
  } finally {
    await Promise.allSettled([client.close(), server.close()]);
    runtime.close();
  }
}

test("property [CE-2]: rankCandidates ignores Object.prototype keys and preserves tie order", () => {
  const rng = makeRng(1001);
  const protoKeys = ["toString", "valueOf", "constructor", "hasOwnProperty", "__proto__"];
  for (let trial = 0; trial < 200; trial++) {
    const candidates = [
      ...protoKeys.map((id, orig) => ({ id, text: id, orig })),
      ...Array.from({ length: randInt(rng, 1, 8) }, (_, i) => ({ id: `c_${i}`, text: `t_${i}`, orig: protoKeys.length + i })),
    ];
    const probabilities = {};
    for (const c of candidates) {
      if (!protoKeys.includes(c.id) || rng() < 0.3) probabilities[c.id] = Math.round(rng() * 5) / 10;
    }
    const ranked = rankCandidates(candidates, probabilities);
    assert.equal(ranked.length, candidates.length);
    for (let i = 0; i < ranked.length; i++) {
      assert.equal(typeof ranked[i].probability, "number");
      assert.equal(Number.isFinite(ranked[i].probability), true);
      if (i > 0) {
        assert.ok(ranked[i - 1].probability >= ranked[i].probability);
        if (ranked[i - 1].probability === ranked[i].probability) {
          assert.ok(ranked[i - 1].orig < ranked[i].orig);
        }
      }
    }
  }
});

test("property [CE-3]: sanitizeId never ends with underscore and ensureUniqueIds always yields distinct IDs", () => {
  const rng = makeRng(1002);
  const alphabet = "abcXYZ012_- !@#$%^&*()/\\.\n\t🔥";
  const boundaryInputs = [
    `${"a".repeat(63)}_b`,
    `${"a".repeat(62)}__b`,
    `${"x".repeat(63)}!y`,
    `${"z".repeat(64)}_tail`,
    "___",
    "",
  ];
  for (const s of boundaryInputs) {
    const out = sanitizeId(s);
    assert.ok(out.length <= 64);
    assert.equal(out.startsWith("_"), false);
    assert.equal(out.endsWith("_"), false);
    if (out.length > 0) assert.match(out, /^[a-zA-Z0-9_.-]+$/);
  }
  for (let trial = 0; trial < 300; trial++) {
    const n = randInt(rng, 1, 25);
    const raw = Array.from({ length: n }, () => {
      if (rng() < 0.25) return { text: "v" };
      const len = randInt(rng, 0, 90);
      let s = "";
      for (let j = 0; j < len; j++) s += alphabet[randInt(rng, 0, alphabet.length - 1)];
      return { id: s, text: "v" };
    });
    const { items } = ensureUniqueIds(raw, "item");
    const ids = items.map((it) => it.id);
    assert.equal(ids.length, raw.length);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) {
      assert.ok(id.length >= 1);
      assert.equal(id.startsWith("_"), false);
      assert.equal(id.endsWith("_"), false);
      assert.match(id, /^[a-zA-Z0-9_.-]+$/);
    }
  }
});

test("property [CE-4]: screenRecommendation fails closed on NaN and verdict_screen rejects review_at > block_at", async () => {
  const rng = makeRng(1003);
  for (let trial = 0; trial < 200; trial++) {
    const reviewAt = rng() * 0.5;
    const blockAt = reviewAt + rng() * 0.5;
    const nanInj = screenRecommendation({ injection: Number.NaN, substance: rng(), relevance: rng(), reviewAt, blockAt });
    assert.notEqual(nanInj.action, "pass");
    assert.equal(nanInj.action, "review");
    const nanSub = screenRecommendation({ injection: 0, substance: Number.NaN, relevance: 1, reviewAt, blockAt });
    assert.equal(nanSub.action, "skip");
    const nanRel = screenRecommendation({ injection: 0, substance: 1, relevance: Number.NaN, reviewAt, blockAt });
    assert.equal(nanRel.action, "skip");
    const blocked = screenRecommendation({ injection: blockAt + 0.01, substance: 1, relevance: 1, reviewAt, blockAt });
    assert.equal(blocked.action, "block");
  }

  let calls = 0;
  await withLocalServer((req, res) => {
    calls++;
    req.resume();
    req.on("end", () => res.writeHead(200).end("{}"));
  }, async (port) => {
    await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
      const res = await client.callTool({ name: "verdict_screen", arguments: { text: "hello", review_at: 0.8, block_at: 0.5 } });
      assert.equal(res.isError, true);
      assert.match(res.content[0].text, /review_at/);
      assert.equal(calls, 0);
    });
  });
});

test("property [CE-5 + INV-08]: NaN-safe policy functions, bounded reviewComposite, linear marginOf, and worstAction join-semilattice", () => {
  const rng = makeRng(1004);
  const actions = ["auto", "review", "escalate"];
  for (const a of actions) {
    assert.equal(worstAction([a, a]), a);
    assert.equal(worstAction(["auto", a]), a);
    assert.equal(worstAction(["escalate", a]), "escalate");
    for (const b of actions) {
      assert.equal(worstAction([a, b]), worstAction([b, a]));
      for (const c of actions) {
        assert.equal(worstAction([worstAction([a, b]), c]), worstAction([a, worstAction([b, c])]));
      }
    }
  }

  for (let trial = 0; trial < 300; trial++) {
    assert.equal(reviewAction({ composite: 1, safeToApply: 1, minConfidence: Number.NaN, autoAccept: 0, reviewAt: 0, compositeFloor: 0 }), "escalate");
    assert.equal(reviewAction({ composite: Number.NaN, safeToApply: 1, minConfidence: 1, autoAccept: 0, reviewAt: 0, compositeFloor: 0 }), "escalate");
    assert.equal(reviewAction({ composite: 1, safeToApply: Number.NaN, minConfidence: 1, autoAccept: 0, reviewAt: 0, compositeFloor: 0 }), "escalate");
    assert.equal(claimAction("verified", Number.NaN, 0, 0), "escalate");

    const scores = {
      correctness: rng() < 0.15 ? Number.NaN : rng() * 2,
      specMatch: rng() < 0.15 ? Number.NaN : rng() * 2,
      testGap: rng() < 0.15 ? Number.NaN : rng() * 2,
      blastRadius: rng() < 0.15 ? Number.NaN : rng() * 2,
    };
    const comp = reviewComposite(scores);
    assert.equal(Number.isFinite(comp), true);
    assert.ok(comp >= 0 && comp <= 1);

    const k = randInt(rng, 0, 40);
    const probs = {};
    const vals = [];
    for (let i = 0; i < k; i++) {
      const v = rng();
      probs[`k_${i}`] = v;
      vals.push(v);
    }
    const sorted = [...vals].sort((a, b) => b - a);
    const expected = sorted.length < 2 ? 0 : sorted[0] - sorted[1];
    assert.ok(Math.abs(marginOf(probs) - expected) < 1e-12);
    assert.equal(Number.isFinite(marginOf({ a: Number.NaN, b: 0.5 })), true);
    assert.equal(marginOf({ a: Number.NaN, b: 0.5 }), 0);

    for (const a of actions) {
      assert.equal(requireCompleteContext(a, false), a);
      assert.notEqual(requireCompleteContext(a, true), "auto");
    }
  }
});

test("property [CE-6]: verdict_classify never auto-accepts a near-tie losing class via positive margin", async () => {
  await withLocalServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        answers: {
          i0: { choice: "c1", confidence: 0.99, probabilities: { c0: 0.504, c1: 0.496 } },
        },
        usage: { input_tokens: 10, output_tokens: 5 },
      }));
    });
  }, async (port) => {
    await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
      const res = payload(await client.callTool({
        name: "verdict_classify",
        arguments: {
          items: [{ id: "x", text: "ambiguous" }],
          classes: [{ id: "a", description: "A" }, { id: "b", description: "B" }],
          auto_accept: 0.4,
          minimum_margin: 0.005,
        },
      }));
      assert.equal(res.results[0].classification, "b");
      assert.ok(res.results[0].margin <= 0);
      assert.equal(res.results[0].decision, "review");
    });
  });
});

test("property [INV-09]: verdict_noul partitions [0, 1] disjointly across random floats and 2-decimal pairs", async () => {
  const rng = makeRng(1005);
  const cases = [];
  for (let d = 51; d <= 99; d++) {
    const a = d / 100;
    const comp = (100 - d) / 100;
    cases.push({ autoAccept: a, p: a, expected: "likely" });
    cases.push({ autoAccept: a, p: comp, expected: "unlikely" });
  }
  for (let i = 0; i < 40; i++) {
    const autoAccept = 0.5001 + rng() * 0.499;
    const falseThreshold = 1 - autoAccept;
    cases.push({ autoAccept, p: autoAccept, expected: "likely" });
    cases.push({ autoAccept, p: falseThreshold, expected: "unlikely" });
    cases.push({ autoAccept, p: 0.5, expected: "uncertain" });
  }
  let idx = 0;
  await withLocalServer((req, res) => {
    const c = cases[idx++];
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        answers: { p_proposition0: { noul: c.p, probabilities: { true: c.p, false: 1 - c.p } } },
        usage: { input_tokens: 1, output_tokens: 1 },
      }));
    });
  }, async (port) => {
    await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
      for (const c of cases) {
        const res = payload(await client.callTool({
          name: "verdict_noul",
          arguments: { propositions: ["p"], auto_accept: c.autoAccept },
        }));
        assert.equal(res.results[0].label, c.expected, `p=${c.p} auto=${c.autoAccept}`);
        assert.equal(res.results[0].auto, c.expected !== "uncertain");
      }
    });
  });
});

test("property [CE-7 + CE-8]: loadImages rejects 4k+1 and mispadded base64 and enforces byte caps on files", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const validB64 = png.toString("base64");
  assert.equal((await loadImages([`data:image/png;base64,${validB64}`], { readFilePaths: false })).length, 1);

  for (const bad of [`${validB64}A`, `${validB64.slice(0, -2)}=`, `${validB64}==`, `${validB64}===`, "", `${validB64.slice(0, -1)}-`, `${validB64.slice(0, -1)}_`, `${validB64.slice(0, -1)}é`, `${validB64.slice(0, -1)} `, `${validB64.slice(0, -2)}=A`]) {
    await assert.rejects(
      () => loadImages([`data:image/png;base64,${bad}`], { readFilePaths: false }),
      ImageInputError,
    );
  }

  const dir = mkdtempSync(join(tmpdir(), "verdict-img-prop-"));
  try {
    const overPath = join(dir, "big.png");
    writeFileSync(overPath, Buffer.concat([png, Buffer.alloc(MAX_IMAGE_BYTES - png.length + 1)]));
    await assert.rejects(() => loadImages([overPath], { readFilePaths: true }), /over 5 MiB/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("property [CE-9 / F2]: HTTP mode accepts >4 MiB base64 PNG data URL payloads without returning 413", async () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const bigPng = Buffer.concat([pngHeader, Buffer.alloc(3_500_000 - pngHeader.length, 0x42)]);
  const dataUrl = `data:image/png;base64,${bigPng.toString("base64")}`;
  assert.ok(dataUrl.length > 4 * 1024 * 1024);

  await withLocalServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        answers: {
          injection: { noul: 0.05, probabilities: { true: 0.05, false: 0.95 } },
          substance: { noul: 0.9, probabilities: { true: 0.9, false: 0.1 } },
        },
        usage: { input_tokens: 100, output_tokens: 10 },
      }));
    });
  }, async (jevPort) => {
    const runtime = createVerdictRuntime({ JEV_API_BASE_URL: `http://127.0.0.1:${jevPort}/v1/decisions` });
    const http = await serveHttp(() => createServer({ runtime }), { HOST: "127.0.0.1", PORT: "0" }, () => runtime.close());
    try {
      const response = await fetch(http.url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "verdict_screen", arguments: { text: "screenshot check", images: [dataUrl] } },
        }),
      });
      assert.equal(response.status, 200);
      const bodyText = await response.text();
      assert.match(bodyText, /\\"action\\": \\"pass\\"/);
    } finally {
      http.server.closeAllConnections();
      await new Promise((r) => http.server.close(r));
      runtime.close();
    }
  });
});

test("property [CE-11 / S1]: verdict_verify matrix cap and verdict_screen char cap fail before calling upstream", async () => {
  let calls = 0;
  await withLocalServer((req, res) => {
    calls++;
    req.resume();
    req.on("end", () => res.writeHead(200).end("{}"));
  }, async (port) => {
    await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
      const claims = Array.from({ length: MAX_VERIFY_CLAIMS }, (_, i) => `c${i}`);
      const evidence = Array.from({ length: Math.ceil(MAX_VERIFY_MATRIX / MAX_VERIFY_CLAIMS) + 1 }, (_, i) => ({ id: `e${i}`, text: "x" }));
      const overMatrix = await client.callTool({ name: "verdict_verify", arguments: { claims, evidence } });
      assert.equal(overMatrix.isError, true);
      assert.match(overMatrix.content[0].text, /matrix budget/);

      const overScreen = await client.callTool({ name: "verdict_screen", arguments: { text: "a".repeat(200_001) } });
      assert.equal(overScreen.isError, true);
      assert.equal(calls, 0);
    });
  });
});

test("property [CE-12 / S10]: hook-gate readStdinBounded preserves multi-byte UTF-8 across arbitrary chunk splits and caps size", async () => {
  const rng = makeRng(1006);
  const sample = JSON.stringify({ tool_name: "Bash", tool_input: { command: "echo 🚀🎉日本語 café Ω ∑" } });
  const rawBytes = Buffer.from(sample, "utf8");
  for (let trial = 0; trial < 100; trial++) {
    const chunks = [];
    let offset = 0;
    while (offset < rawBytes.length) {
      const step = randInt(rng, 1, 5);
      chunks.push(rawBytes.subarray(offset, Math.min(rawBytes.length, offset + step)));
      offset += step;
    }
    const decoded = await readStdinBounded(Readable.from(chunks), MAX_STDIN_BYTES);
    assert.equal(decoded, sample);
  }
  const over = await readStdinBounded(Readable.from([Buffer.alloc(MAX_STDIN_BYTES + 1, 0x61)]), MAX_STDIN_BYTES);
  assert.equal(over, null);
  assert.equal(routeLocally({ toolName: "Bash", toolInput: { command: "git status" }, cwd: null }, { allow: /^Bash git status$/ }).judge, false);
});

test("property [CE-13 / S8 + E2]: runRegexBatch isolates ReDoS, deduplicates patterns, honors pre-abort, and stays healthy", async () => {
  const preAborted = new AbortController();
  preAborted.abort(new Error("pre-aborted"));
  const abortedRes = await runRegexBatch("abc", [{ pattern: "a", flags: "g" }], preAborted.signal);
  assert.equal(abortedRes[0].error, "request aborted");

  const fields = [
    ...Array.from({ length: 15 }, (_, i) => ({ pattern: `k${i}=\\d+`, flags: "g" })),
    { pattern: "(a+)+$", flags: "g" },
    ...Array.from({ length: 16 }, () => ({ pattern: "k0=\\d+", flags: "g" })),
  ];
  const doc = `${Array.from({ length: 15 }, (_, i) => `k${i}=${i}`).join(" ")} ${"a".repeat(32)}!`;
  const bigDoc = `${Array.from({ length: 32 }, (_, i) => `f${i}=val${i}`).join(" ")} ${"filler ".repeat(1400)} ${"a".repeat(32)}!`;
  const shardedSpecs = Array.from({ length: 32 }, (_, i) => (i === 19 ? { pattern: "(a+)+$", flags: "g" } : { pattern: `f${i}=val\\d+`, flags: "g" }));
  const [results, sharded] = await Promise.all([
    runRegexBatch(doc, fields),
    runRegexBatch(bigDoc, shardedSpecs),
  ]);
  assert.equal(results.length, 32);
  for (let i = 0; i < 15; i++) {
    assert.equal(results[i].error, null);
    assert.deepEqual(results[i].candidates, [`k${i}=${i}`]);
  }
  assert.match(results[15].error ?? "", /timed out/);
  for (let i = 16; i < 32; i++) {
    assert.equal(results[i].error, null);
    assert.deepEqual(results[i].candidates, ["k0=0"]);
  }
  assert.equal(sharded.length, 32);
  for (let i = 0; i < 32; i++) {
    if (i === 19) assert.match(sharded[i].error ?? "", /timed out/);
    else { assert.equal(sharded[i].error, null); assert.deepEqual(sharded[i].candidates, [`f${i}=val${i}`]); }
  }

  const followup = await runRegexBatch("price=$42.50", [{ pattern: "\\$\\d+\\.\\d{2}", flags: "g" }]);
  assert.equal(followup[0].error, null);
  assert.deepEqual(followup[0].candidates, ["$42.50"]);
  closeRegexWorkers();
});

test("property [F1 + F4 + INV-15]: singleflight coalescing, detached aborts, opt-in cache safety, and ShadowRunner monotonicity & liveness", async () => {
  const rng = makeRng(1007);
  for (let trial = 0; trial < 200; trial++) {
    const s = rng();
    assert.equal(shadowAction("block", s), "block");
    assert.equal(shadowAction("review", s), "review");
    assert.equal(shadowAction("skip", s), "skip");
    const lifted = shadowAction("pass", s);
    assert.ok(lifted === "pass" || lifted === "review");
    assert.notEqual(lifted, "block");
    if (s + 0.05 <= 1) {
      const rank = { pass: 0, review: 1, block: 2 };
      assert.ok(rank[shadowAction("pass", s + 0.05)] >= rank[lifted]);
    }
  }

  let hits = 0;
  let releaseUpstream;
  await withLocalServer((req, res) => {
    hits++;
    req.resume();
    req.on("end", () => {
      const reply = () => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          answers: { q: { noul: 0.9, probabilities: { true: 0.9, false: 0.1 } } },
          usage: { input_tokens: 11, output_tokens: 3 },
        }));
      };
      if (hits === 1) releaseUpstream = reply;
      else reply();
    });
  }, async (port) => {
    const runtime = createVerdictRuntime({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, { cacheTtlMs: 60_000 });
    try {
      const shortCtrl = new AbortController();
      const longCtrl = new AbortController();
      const q = { q: { type: "noul", instructions: "ok?", criteria: { true: "y", false: "n" } } };
      const p1 = runtime.ask({ text: "same" }, q, shortCtrl.signal);
      const p2 = runtime.ask({ text: "same" }, q, longCtrl.signal);
      const p3 = runtime.ask({ text: "same" }, q, undefined);
      await new Promise((r) => setTimeout(r, 15));
      shortCtrl.abort(new Error("caller-1-timeout"));
      await assert.rejects(p1, /caller-1-timeout/);
      releaseUpstream();
      const [r2, r3] = await Promise.all([p2, p3]);
      assert.equal(hits, 1);
      assert.equal(r2.usage.input_tokens, 11);
      assert.equal(r3.usage.input_tokens, 11);

      const cached = await runtime.ask({ text: "same" }, q, undefined);
      assert.equal(hits, 1);
      assert.equal(cached.cached, true);
      assert.equal(cached.usage.input_tokens, 0);
      assert.equal(cached.usage.output_tokens, 0);

      const preAborted = new AbortController();
      preAborted.abort(new Error("already-aborted"));
      await assert.rejects(() => runtime.ask({ text: "fresh" }, q, preAborted.signal), /already-aborted/);
      assert.equal(hits, 1);

      const imgA = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
      const imgB = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAAC";
      const [ir1, ir2] = await Promise.all([runtime.ask({ text: "img" }, q, undefined, [imgA]), runtime.ask({ text: "img" }, q, undefined, [imgA])]);
      assert.equal(hits, 2);
      assert.equal(ir1.usage.input_tokens, 11);
      assert.equal(ir2.usage.input_tokens, 11);
      const irCached = await runtime.ask({ text: "img" }, q, undefined, [imgA]);
      assert.equal(hits, 2);
      assert.equal(irCached.cached, true);
      const irDiff = await runtime.ask({ text: "img" }, q, undefined, [imgB]);
      assert.equal(hits, 3);
      assert.equal(irDiff.cached, undefined);
    } finally {
      runtime.close();
    }
  });

  let maxConcurrent = 0;
  let active = 0;
  const logged = [];
  const runner = new ShadowRunner({
    quietMs: 5,
    ask: async () => {
      active++;
      maxConcurrent = Math.max(maxConcurrent, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return { answers: {}, usage: { input_tokens: 1, output_tokens: 1, mode: "isolated" }, provider: "local", model: "m" };
    },
    log: async (entry) => { logged.push(entry); },
  });
  try {
    for (let i = 0; i < 5; i++) {
      runner.enqueue({ screenId: `s_${i}`, content: `text_${i}`, fixed: { injection: {}, substance: {} }, baseAction: "pass", injectionBase: 0.05 });
    }
    await runner.idle();
    assert.equal(maxConcurrent, 1);
    assert.equal(logged.length, 5);
  } finally {
    runner.close();
  }
});

test("property [INV-18]: verdict_review and verdict_gate never return action=auto when inputs are truncated", async () => {
  await withLocalServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      const answers = {};
      for (const [k, q] of Object.entries(body.questions)) {
        if (q.type === "score") {
          const good = k.includes("correctness") || k.includes("spec_match");
          answers[k] = { score: good ? 2 : 0, confidence: 0.99, probabilities: good ? { "0": 0.01, "1": 0.01, "2": 0.98 } : { "0": 0.98, "1": 0.01, "2": 0.01 } };
        } else if (q.type === "noul") {
          answers[k] = { noul: 0.99, confidence: 0.99, probabilities: { true: 0.99, false: 0.01 } };
        } else {
          answers[k] = { choice: "verified", confidence: 0.99, probabilities: { verified: 0.98, contradicted: 0.01, unsupported: 0.01 } };
        }
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ answers, usage: { input_tokens: 100, output_tokens: 20 } }));
    });
  }, async (port) => {
    await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
      const hugeDiff = "+".repeat(MAX_REVIEW_DOC_CHARS + 50);
      const rev = payload(await client.callTool({ name: "verdict_review", arguments: { request: "apply patch", diff: hugeDiff, auto_accept: 0.5, review_at: 0.1 } }));
      assert.equal(rev.truncated, true);
      assert.notEqual(rev.action, "auto");

      const gate = payload(await client.callTool({
        name: "verdict_gate",
        arguments: { request: "apply patch", diff: hugeDiff, claims: ["tests pass"], evidence: "ok", auto_accept: 0.5, review_at: 0.1 },
      }));
      assert.equal(gate.truncated, true);
      assert.notEqual(gate.action, "auto");
    });
  });
});

test("property [INV-10 + INV-11]: verdict_verify avoids none/none_N collisions and downgrades off-subject contradictions", async () => {
  const rng = makeRng(1008);
  for (let trial = 0; trial < 20; trial++) {
    const n = randInt(rng, 2, 6);
    const evidence = Array.from({ length: n }, (_, i) => ({
      id: i === 0 ? "none" : `none_${i}`,
      text: `evidence item ${i}`,
    }));
    let seenSourceKeys = [];
    await withLocalServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw);
        seenSourceKeys = Object.keys(body.questions.source_claim0.criteria);
        const noEvKey = seenSourceKeys.find((k) => !evidence.some((e) => e.id === k));
        const probs = Object.fromEntries(seenSourceKeys.map((k) => [k, k === noEvKey ? 0.99 : 0.01 / (seenSourceKeys.length - 1)]));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          answers: {
            relation_claim0: { choice: "contradicts", confidence: 0.99, probabilities: { supports: 0.01, contradicts: 0.98, says_nothing: 0.01 } },
            subject_claim0: { noul: 0.1, probabilities: { true: 0.1, false: 0.9 } },
            source_claim0: { choice: noEvKey, confidence: 0.99, probabilities: probs },
          },
          usage: { input_tokens: 10, output_tokens: 5 },
        }));
      });
    }, async (port) => {
      await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
        const res = payload(await client.callTool({
          name: "verdict_verify",
          arguments: { claims: ["build failed"], evidence, subject_at: 0.5 },
        }));
        assert.equal(seenSourceKeys.length, evidence.length + 1);
        assert.equal(res.results[0].verdict, "unsupported");
        assert.equal(res.results[0].relation_verdict, "contradicted");
        assert.equal(res.results[0].action, "review");
        assert.equal(res.results[0].supporting_evidence, null);
      });
    });
  }
});

test("property [CE-15]: choiceMargin and verdict_compare/verdict_extract never auto-accept a near-tie losing choice", async () => {
  const rng = makeRng(1501);
  for (let trial = 0; trial < 300; trial++) {
    const delta = 0.001 + rng() * 0.008;
    const winner = 0.5 + delta / 2;
    const loser = 0.5 - delta / 2;
    const probs = { a: winner, b: loser };
    assert.ok(choiceMargin(probs, "a") > 0);
    assert.ok(choiceMargin(probs, "b") < 0);
    assert.equal(choiceMargin(probs, "toString"), 0);
    assert.equal(choiceMargin({ a: Number.NaN, b: 0.5 }, "a"), 0);
  }

  await withLocalServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      const answers = {};
      if (body.questions.overall) {
        answers.overall = { choice: "same_fact", confidence: 0.99, probabilities: { same_fact: 0.496, contradicts: 0.504, different_facts: 0 } };
      }
      if (body.questions.f0) {
        answers.f0 = { choice: "c0", confidence: 0.99, probabilities: { c0: 0.496, c1: 0.504, none_of_them: 0 } };
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ answers, usage: { input_tokens: 10, output_tokens: 4 } }));
    });
  }, async (port) => {
    await withInMemoryServer({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, {}, async (client) => {
      const cmp = payload(await client.callTool({
        name: "verdict_compare",
        arguments: { passage_a: "A", passage_b: "B", auto_accept: 0.4, minimum_margin: 0.001 },
      }));
      assert.ok(cmp.overall.margin < 0);
      assert.equal(cmp.overall.decision, "review");

      const ext = payload(await client.callTool({
        name: "verdict_extract",
        arguments: {
          document: "id=100 id=200",
          fields: [{ id: "item_id", pattern: "id=\\d+", description: "item id" }],
          auto_accept: 0.4,
          minimum_margin: 0.001,
        },
      }));
      assert.ok(ext.results[0].margin < 0);
      assert.equal(ext.results[0].status, "review");
    });
  });
});

test("property [CE-16 + CE-22]: runRegexBatch tracks per-pattern progress and unrelated runtime.close() never kills busy workers", async () => {
  await runRegexBatch("warmup", [{ pattern: "w", flags: "g" }]);
  let n = 15;
  let singleMs = 0;
  for (; n <= 24; n++) {
    const sample = `${"a".repeat(n)}!`;
    const t0 = performance.now();
    await runRegexBatch(sample, [{ pattern: `(?:a+)+X${n}`, flags: "g" }], undefined, 5_000);
    singleMs = performance.now() - t0;
    if (singleMs >= 20) break;
  }
  const timeoutMs = Math.max(100, Math.min(500, Math.ceil(singleMs * 4)));
  const letters = ["a", "b", "c", "d", "e", "f"];
  const benignDoc = letters.map((ch) => `${ch.repeat(n)}!`).join(" ");
  const benignSpecs = letters.map((ch) => ({ pattern: `(?:${ch}+)+Q`, flags: "g" }));

  const t0 = performance.now();
  const benignPromise = runRegexBatch(benignDoc, benignSpecs, undefined, timeoutMs);
  await new Promise((r) => setTimeout(r, 15));
  const unrelated = createVerdictRuntime({ JEV_API_BASE_URL: "http://127.0.0.1:1/v1/decisions" });
  unrelated.close();
  const benignRes = await benignPromise;
  const elapsed = performance.now() - t0;
  assert.ok(elapsed > timeoutMs, `expected cumulative batch runtime (${elapsed.toFixed(1)}ms) > per-pattern timeoutMs (${timeoutMs}ms)`);
  for (const r of benignRes) assert.equal(r.error, null);

  const mixedDoc = `${"a".repeat(n)}! ${"z".repeat(n + 6)}! ok=42`;
  const mixedRes = await runRegexBatch(mixedDoc, [
    { pattern: "ok=\\d+", flags: "g" },
    { pattern: "(?:z+)+Q", flags: "g" },
  ], undefined, timeoutMs);
  assert.equal(mixedRes[0].error, null);
  assert.deepEqual(mixedRes[0].candidates, ["ok=42"]);
  assert.match(mixedRes[1].error ?? "", new RegExp(`timed out after ${timeoutMs}ms`));
  closeRegexWorkers();
});

test("property [CE-17]: singleflight evicts aborted last waiter synchronously and hashKey separates NUL-containing values", async () => {
  let hits = 0;
  let firstReceived;
  const sawFirst = new Promise((r) => { firstReceived = r; });
  await withLocalServer((req, res) => {
    hits++;
    const current = hits;
    req.resume();
    req.on("end", () => {
      if (current === 1) { firstReceived(); return; }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ answers: { q: { noul: Number((0.8 + current * 0.01).toFixed(2)) } }, usage: { input_tokens: 5, output_tokens: 2 } }));
    });
  }, async (port) => {
    const runtime = createVerdictRuntime({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions` }, { cacheTtlMs: 60_000 });
    try {
      const q = { q: { type: "noul", instructions: "ok?", criteria: { true: "y", false: "n" } } };
      const c1 = new AbortController();
      const c2 = new AbortController();
      const p1 = runtime.ask({ text: "race" }, q, c1.signal);
      await sawFirst;
      c1.abort(new Error("caller1-aborted"));
      const p2 = runtime.ask({ text: "race" }, q, c2.signal);
      await assert.rejects(p1, /caller1-aborted/);
      const r2 = await p2;
      assert.equal(hits, 2);
      assert.equal(r2.answers.q.noul, 0.82);

      const rtA = createVerdictRuntime({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions`, VERDICT_MCP_MODEL: "a\0b" }, { cacheTtlMs: 60_000 });
      try {
        const ra = await rtA.ask({ x: "c" }, q, undefined);
        const rb = await rtA.ask({ x: "c\0" }, q, undefined);
        assert.equal(ra.cached, undefined);
        assert.equal(rb.cached, undefined);
        assert.equal(hits, 4);
      } finally {
        rtA.close();
      }
    } finally {
      runtime.close();
    }
  });
});

test("property [CE-18]: HTTP server rejects malformed Content-Length and bounds concurrent chunked bodies", async () => {
  const runtime = createVerdictRuntime({ JEV_API_BASE_URL: "http://127.0.0.1:1/v1/decisions" });
  const http = await serveHttp(() => createServer({ runtime }), { HOST: "127.0.0.1", PORT: "0" }, () => runtime.close());
  const port = Number(new URL(http.url).port);
  const rawExchange = (wire) => new Promise((resolve, reject) => {
    const sock = connect({ host: "127.0.0.1", port });
    let buf = "";
    sock.on("error", reject);
    sock.on("data", (d) => {
      buf += d.toString("utf8");
      if (buf.includes("\r\n\r\n")) { sock.destroy(); resolve(buf); }
    });
    sock.on("connect", () => sock.write(wire));
  });
  const holdChunked = () => new Promise((resolve, reject) => {
    const sock = connect({ host: "127.0.0.1", port });
    sock.on("error", () => {});
    sock.once("error", reject);
    sock.on("connect", () => {
      sock.write("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n1\r\n{\r\n");
      resolve(sock);
    });
  });
  const held = [];
  try {
    const bad1 = await rawExchange("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: abc\r\n\r\n");
    assert.match(bad1, /^HTTP\/1\.1 400 /);
    const bad2 = await rawExchange("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: -5\r\n\r\n");
    assert.match(bad2, /^HTTP\/1\.1 400 /);

    held.push(await holdChunked(), await holdChunked());
    await new Promise((r) => setTimeout(r, 40));
    const thirdChunked = await rawExchange("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n1\r\n{\r\n");
    assert.match(thirdChunked, /^HTTP\/1\.1 429 /);
    assert.match(thirdChunked.toLowerCase(), /retry-after:\s*1/);

    const smallKnown = await rawExchange("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}");
    assert.doesNotMatch(smallKnown, /^HTTP\/1\.1 429 /);
  } finally {
    for (const s of held) s.destroy();
    http.server.closeAllConnections();
    await new Promise((r) => http.server.close(r));
    runtime.close();
  }
});

test("property [CE-19]: evaluateDecide guards candidate count, duplicates, escape-hatch collisions, and prototype-named IDs", async () => {
  const stubRuntime = {
    model: "stub", scoreLog: undefined, shadow: undefined, close() {},
    async ask(_state, questions) {
      const answers = {};
      for (const [k, q] of Object.entries(questions)) {
        const keys = Object.keys(q.criteria);
        const pickKey = keys[0];
        const probs = Object.fromEntries(keys.map((key) => [key, key === pickKey ? 0.9 : 0.1 / (keys.length - 1)]));
        answers[k] = { choice: pickKey, confidence: 0.95, probabilities: probs };
      }
      return { answers, usage: { input_tokens: 10, output_tokens: 4 }, provider: "local", model: "stub" };
    },
  };
  await assert.rejects(() => evaluateDecide({ decision: "d", evidence: "e", priorities: "p", candidates: [] }, stubRuntime, undefined), /at least 2 candidates/);
  await assert.rejects(() => evaluateDecide({ decision: "d", evidence: "e", priorities: "p", candidates: [{ id: "only", description: "one" }] }, stubRuntime, undefined), /at least 2 candidates/);
  await assert.rejects(() => evaluateDecide({ decision: "d", evidence: "e", priorities: "p", candidates: [{ id: "a", description: "1" }, { id: "a", description: "2" }] }, stubRuntime, undefined), /Duplicate candidate id/);
  for (const hatch of ["ask_user", "investigate", "none"]) {
    await assert.rejects(() => evaluateDecide({ decision: "d", evidence: "e", priorities: "p", candidates: [{ id: hatch, description: "1" }, { id: "b", description: "2" }] }, stubRuntime, undefined), /collides with an escape hatch/);
    const okNoHatch = await evaluateDecide({ decision: "d", evidence: "e", priorities: "p", candidates: [{ id: hatch, description: "1" }, { id: "b", description: "2" }], escape_hatches: false }, stubRuntime, undefined);
    assert.equal(okNoHatch.recommendation.selected, hatch);
  }
  const protoCandidates = [{ id: "constructor", description: "A" }, { id: "toString", description: "B" }, { id: "valueOf", description: "C" }];
  const res = await evaluateDecide({ decision: "pick", evidence: "ev", priorities: "pr", candidates: protoCandidates, requirements: ["req1"], escalate_on_contradiction: true }, stubRuntime, undefined);
  assert.equal(res.recommendation.selected, "constructor");
  assert.equal(res.recommendation.escaped, false);
  assert.equal(res.checks[0].candidate, "constructor");
});

test("property [PR #24/#26]: local Verdict setup errors include guidance without leaking secrets and never poison cache", async () => {
  const q = { q: { type: "noul", instructions: "ok?", criteria: { true: "y", false: "n" } } };
  const unconfigured = createVerdictRuntime({});
  try {
    await assert.rejects(() => unconfigured.ask({ text: "x" }, q, undefined), (err) => {
      assert.equal(err.code, "verdict_not_configured");
      assert.match(err.message, /Action required:/);
      assert.ok(err.message.includes(VERDICT_APP_URL));
      return true;
    });
  } finally {
    unconfigured.close();
  }

  const unreachable = createVerdictRuntime({ JEV_API_BASE_URL: "http://127.0.0.1:1/v1/decisions", VERDICT_MCP_MAX_ATTEMPTS: "1" });
  try {
    await assert.rejects(() => unreachable.ask({ text: "x" }, q, undefined), (err) => {
      assert.equal(err.code, "verdict_unreachable");
      assert.match(err.message, /Action required:/);
      assert.ok(err.message.includes(VERDICT_APP_URL));
      return true;
    });
  } finally {
    unreachable.close();
  }

  for (const [status, expectedCode] of [[503, "verdict_unavailable"], [404, "verdict_not_found"]]) {
    let calls = 0;
    await withLocalServer((req, res) => {
      calls++;
      req.resume();
      req.on("end", () => {
        if (calls === 1) {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: `INTERNAL_SECRET_BODY_${status}` }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ answers: { q: { noul: 0.91 } }, usage: { input_tokens: 4, output_tokens: 2 } }));
      });
    }, async (port) => {
      const rt = createVerdictRuntime({ JEV_API_BASE_URL: `http://127.0.0.1:${port}/v1/decisions`, VERDICT_MCP_MAX_ATTEMPTS: "1" }, { cacheTtlMs: 60_000 });
      try {
        await assert.rejects(() => rt.ask({ text: "same" }, q, undefined), (err) => {
          assert.equal(err.code, expectedCode);
          assert.match(err.message, /Action required:/);
          assert.ok(err.message.includes(VERDICT_APP_URL));
          assert.equal(err.message.includes("INTERNAL_SECRET_BODY"), false);
          return true;
        });
        const recovered = await rt.ask({ text: "same" }, q, undefined);
        assert.equal(recovered.answers.q.noul, 0.91);
        assert.equal(recovered.cached, undefined);
      } finally {
        rt.close();
      }
    });
  }

  await withLocalServer((req, res) => {
    req.resume();
    req.on("end", () => { res.writeHead(503, { "retry-after": "0" }).end("remote down"); });
  }, async (port) => {
    const remote = createVerdictRuntime({ JEV_PROVIDER: "typesafe", TYPESAFE_API_KEY: "ts-key", TYPESAFE_BASE_URL: `http://127.0.0.1:${port}` });
    try {
      await assert.rejects(() => remote.ask({ text: "remote" }, q, undefined), (err) => {
        assert.equal(err.message.includes("Action required:"), false);
        assert.equal(err.message.includes(VERDICT_APP_URL), false);
        return true;
      });
    } finally {
      remote.close();
    }
  });
});
