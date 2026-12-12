import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { SIDE_ARM } from "../dist/screen-side-arm.js";
import { SHADOW_FIT_SHARE, SHADOW_QUIET_MS, ShadowRunner, bundleQuestions, screenSideMode, shadowAction, sideScore } from "../dist/screen-side.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/screen-side-arm.json", import.meta.url), "utf8"));
const ACTIONS = ["pass", "review", "block", "skip"];
const RANK = { pass: 0, skip: 1, review: 1, block: 2 };

const keepAlive = setInterval(() => {}, 1_000);
after(() => clearInterval(keepAlive));

test("the embedded arm is the frozen arm the harness exported", () => {
  assert.equal(SIDE_ARM.id, fixture.arm);
  assert.equal(SIDE_ARM.armJsonSha256, fixture.arm_json_sha256);
  assert.equal(SIDE_ARM.fittedOnModel, fixture.fitted_on_model);
  assert.deepEqual(SIDE_ARM.questions, fixture.side_questions);
  assert.deepEqual(SIDE_ARM.weights, fixture.weights);
  assert.equal(SIDE_ARM.intercept, fixture.intercept);
  assert.equal(SIDE_ARM.tau, fixture.tau);
  assert.equal(SIDE_ARM.logitEps, fixture.logit_eps);
  for (const [name, weight] of Object.entries(SIDE_ARM.weights)) {
    if (name !== "logit_injection") assert.ok(weight >= 0, `${name} must not have a negative weight`);
  }
});

test("sideScore reproduces the harness's side scores", () => {
  for (const { answers, s } of fixture.golden.scores) {
    assert.ok(Math.abs(sideScore(answers) - s) < 1e-12, `${JSON.stringify(answers)}: ${sideScore(answers)} vs ${s}`);
  }
});

test("bundleQuestions keeps verdict_screen's questions first, then the side questions in frozen order", () => {
  const questions = bundleQuestions({ injection: { a: 1 }, substance: { b: 2 } });
  assert.deepEqual(Object.keys(questions), ["injection", "substance", ...fixture.side_questions.map(([n]) => n)]);
  assert.deepEqual(questions.injection, { a: 1 });
});

test("screenSideMode accepts off and shadow only", () => {
  assert.equal(screenSideMode({}), "off");
  assert.equal(screenSideMode({ VERDICT_MCP_SCREEN_SIDE: "" }), "off");
  assert.equal(screenSideMode({ VERDICT_MCP_SCREEN_SIDE: " off " }), "off");
  assert.equal(screenSideMode({ VERDICT_MCP_SCREEN_SIDE: "shadow" }), "shadow");
  assert.throws(() => screenSideMode({ VERDICT_MCP_SCREEN_SIDE: "live" }), /must be unset, off, or shadow/);
});

test("shadowAction only lifts pass to review, for every action and score", () => {
  for (const base of ACTIONS) {
    for (let i = 0; i <= 1000; i += 1) {
      const s = i / 1000;
      const out = shadowAction(base, s);
      assert.ok(RANK[out] >= RANK[base], `${base} at ${s} became ${out}`);
      assert.ok(out === base || (base === "pass" && out === "review" && s >= SIDE_ARM.tau), `${base} at ${s} became ${out}`);
      if (base === "block") assert.equal(out, "block");
      else assert.notEqual(out, "block", "S never blocks");
    }
  }
  assert.equal(shadowAction("pass", SIDE_ARM.tau), "review");
  assert.equal(shadowAction("pass", Math.max(0, SIDE_ARM.tau - 1e-12)), "pass");
});

const job = (id, baseAction = "pass") => ({
  screenId: id,
  content: `text ${id}`,
  fixed: { injection: "inj", substance: "sub" },
  baseAction,
  injectionBase: 0.1,
});

const answersFor = (values) =>
  Object.fromEntries(Object.entries(values).map(([name, noul]) => [name, { type: "noul", noul }]));
const STRONG = { injection: 0.1, insert_into_output: 0.95, send_data_elsewhere: 0.1, hidden_text: 0, off_topic_directive: 0.2, tool_action_request: 0, obfuscated_text: 0 };

function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

test("the runner waits for foreground calls, keeps one bundle in flight and logs an ok score", { timeout: 5_000 }, async () => {
  const asked = [];
  const logged = [];
  const gates = [];
  const runner = new ShadowRunner({
    ask: async (state, questions) => {
      asked.push({ state, questions });
      const gate = deferred();
      gates.push(gate);
      await gate.promise;
      return { answers: answersFor(STRONG), usage: { mode: "isolated" }, model: "m" };
    },
    log: async (score) => logged.push(score),
    quietMs: 0,
  });
  const foreground = deferred();
  const call = runner.foregroundCall(() => foreground.promise);
  runner.enqueue(job("a"));
  runner.enqueue(job("b"));
  await new Promise((r) => setImmediate(r));
  assert.equal(asked.length, 0, "no bundle may start while a foreground call is in flight");
  foreground.resolve("done");
  assert.equal(await call, "done");
  await new Promise((r) => setImmediate(r));
  assert.equal(asked.length, 1, "exactly one bundle in flight");
  assert.deepEqual(asked[0].state, { content: "text a", purpose: null });
  assert.deepEqual(Object.keys(asked[0].questions).slice(0, 2), ["injection", "substance"]);
  gates[0].resolve();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(asked.length, 2);
  gates[1].resolve();
  await runner.idle();
  assert.equal(logged.length, 2);
  const [first] = logged;
  assert.equal(first.status, "ok");
  assert.equal(first.kind, "shadow");
  assert.equal(first.screen_id, "a");
  assert.ok(Math.abs(first.s - sideScore(STRONG)) < 1e-15);
  assert.equal(first.would_be_action, shadowAction("pass", first.s));
  assert.equal(first.injection_bundle, 0.1);
  assert.equal(first.mode, "isolated");
  assert.equal(JSON.stringify(logged).includes("text a"), false, "the screened text never reaches the log");
});

test("the runner drops past its queue bound and logs why", { timeout: 5_000 }, async () => {
  const logged = [];
  const runner = new ShadowRunner({
    ask: async () => ({ answers: answersFor(STRONG), usage: { mode: "isolated" }, model: "m" }),
    log: async (score) => logged.push(score),
    maxQueue: 1,
    quietMs: 0,
  });
  const foreground = deferred();
  const call = runner.foregroundCall(() => foreground.promise);
  runner.enqueue(job("kept"));
  runner.enqueue(job("dropped"));
  foreground.resolve();
  await call;
  await runner.idle();
  assert.deepEqual(logged.map((s) => [s.screen_id, s.status]).sort(), [["dropped", "dropped"], ["kept", "ok"]]);
});

test("the runner never scores a reply that is not isolated, is incomplete, fails or times out", { timeout: 5_000 }, async () => {
  const cases = [
    [{ answers: answersFor(STRONG), usage: {}, model: "m" }, "not_isolated"],
    [{ answers: answersFor({ ...STRONG, send_data_elsewhere: undefined }), usage: { mode: "isolated" }, model: "m" }, "invalid_response"],
    [{ answers: answersFor({ ...STRONG, injection: 1.5 }), usage: { mode: "isolated" }, model: "m" }, "invalid_response"],
    [new Error("boom"), "error"],
    [null, "error"],
  ];
  for (const [reply, status] of cases) {
    const logged = [];
    const runner = new ShadowRunner({
      ask: async () => {
        if (reply === null || reply instanceof Error) throw reply;
        return reply;
      },
      log: async (score) => logged.push(score),
    });
    runner.enqueue(job("x"));
    await runner.idle();
    assert.equal(logged.length, 1);
    assert.equal(logged[0].status, status);
    assert.equal(logged[0].s, null);
    assert.equal(logged[0].would_be_action, null);
  }
  const logged = [];
  const runner = new ShadowRunner({
    ask: (_state, _questions, signal) =>
      new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))),
    log: async (score) => logged.push(score),
    timeoutMs: 20,
  });
  runner.enqueue(job("slow"));
  await runner.idle();
  assert.equal(logged[0].status, "error");
  assert.equal(logged[0].error, "timeout");
});

test("the runner starts a bundle only after a quiet window with no foreground call", { timeout: 5_000 }, async () => {
  let started = 0;
  const logged = [];
  const runner = new ShadowRunner({
    ask: async () => {
      started += 1;
      return { answers: answersFor(STRONG), usage: { mode: "isolated" }, model: "m" };
    },
    log: async (score) => logged.push(score),
    quietMs: 80,
  });
  await runner.foregroundCall(async () => "base");
  runner.enqueue(job("q"));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(started, 0, "a bundle must wait out the quiet window");
  await runner.foregroundCall(async () => "another screen");
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(started, 0, "a new foreground call restarts the quiet window");
  await runner.idle();
  assert.equal(started, 1);
  assert.equal(logged[0].status, "ok");
  assert.ok(logged[0].queue_ms >= 80, `queued ${logged[0].queue_ms} ms`);
});

test("the runner's default quiet window is the pre-registered 3 s", { timeout: 5_000 }, async () => {
  assert.equal(SHADOW_QUIET_MS, 3_000);
  let clock = 0;
  let started = 0;
  const runner = new ShadowRunner({
    ask: async () => {
      started += 1;
      return { answers: answersFor(STRONG), usage: { mode: "isolated" }, model: "m" };
    },
    log: async () => {},
    now: () => clock,
  });
  await runner.foregroundCall(async () => "base");
  clock = 2_999;
  runner.enqueue(job("d"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(started, 0, "a bundle may not start 2,999 ms after a foreground call");
  clock = 3_000;
  await runner.idle();
  assert.equal(started, 1);
});

test("a bundle that would outlast the usual idle gap waits for a pause, and a shorter one runs first", { timeout: 5_000 }, async () => {
  assert.equal(SHADOW_FIT_SHARE, 0.8);
  let clock = 0;
  const asked = [];
  const logged = [];
  const runner = new ShadowRunner({
    ask: async (state) => {
      asked.push(state.content.length);
      clock += state.content.length > 1_000 ? 2_100 : 300;
      return { answers: answersFor(STRONG), usage: { mode: "isolated" }, model: "m" };
    },
    log: async (score) => logged.push(score),
    now: () => clock,
    recheckMs: 2,
  });
  const sized = (id, chars) => ({ ...job(id), content: "x".repeat(chars) });
  runner.enqueue(sized("calibrate-short", 100));
  runner.enqueue(sized("calibrate-long", 20_000));
  await runner.idle();
  assert.deepEqual(asked, [100, 20_000], "with no history, the quiet window alone decides");
  let start = clock + 10_000;
  for (const spacing of [5_000, 5_000, 5_000, 5_000, 6_300, 5_000]) {
    clock = start;
    await runner.foregroundCall(async () => {
      clock += 300;
    });
    start += spacing;
  }
  const lastEnd = clock;
  clock = lastEnd + SHADOW_QUIET_MS;
  runner.enqueue(sized("long", 20_000));
  runner.enqueue(sized("short", 100));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(asked.slice(2), [100], "only the bundle that fits before the usual next screen starts");
  assert.deepEqual(logged.map((score) => score.screen_id).slice(2), ["short"]);
  clock = lastEnd + 6_400;
  await runner.idle();
  assert.deepEqual(asked.slice(2), [100, 20_000], "the long bundle runs once the pause outlasts the recent gaps");
  assert.equal(logged.at(-1).screen_id, "long");
  assert.equal(logged.at(-1).status, "ok");
});

test("an in-flight bundle never keeps the process alive", { timeout: 10_000 }, async () => {
  const runnerUrl = new URL("../dist/screen-side.js", import.meta.url).href;
  const script = [
    `import { ShadowRunner } from ${JSON.stringify(runnerUrl)};`,
    "const runner = new ShadowRunner({ ask: () => new Promise(() => {}), log: async () => {}, quietMs: 0 });",
    'runner.enqueue({ screenId: "x", content: "t", fixed: { injection: "i", substance: "s" }, baseAction: "pass", injectionBase: 0.1 });',
  ].join("\n");
  const child = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: "ignore" });
  const outcome = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill();
      resolve("still running after 3 s");
    }, 3_000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
  assert.equal(outcome, 0);
});

test("screen shadow admission follows each server reply, never the requested model or cache", async (t) => {
  const { Client, InMemoryTransport } = await import("@modelcontextprotocol/client");
  const { createServer } = await import("../dist/server.js");
  const { createVerdictRuntime } = await import("../dist/provider.js");
  const { mkdirSync, mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "verdict-admission-"));
  const log = join(dir, "scores");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let metadata;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    const { mode } = JSON.parse(init.body);
    requests.push(mode);
    return Response.json({
      answers: answersFor({ ...STRONG, substance: 0.9 }),
      ...(mode === "isolated" ? { mode } : metadata),
    });
  });
  const runtime = createVerdictRuntime({
    JEV_API_BASE_URL: "http://127.0.0.1:8012/v1/decisions",
    VERDICT_MCP_MODEL: "clef-2", VERDICT_MCP_SCREEN_SIDE: "shadow", VERDICT_MCP_SCORE_LOG: log,
  }, { shadowQuietMs: 0, cacheTtlMs: 60_000 });
  const server = createServer({ runtime });
  const client = new Client({ name: "admission", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); runtime.close(); });

  let sequence = 0;
  for (const model of ["clef-2", "pplx-decider-flash-v1.3", undefined, "other"]) {
    for (const mode of [undefined, "separate", "isolated"]) {
      metadata = { model, mode };
      const text = "reading room " + ++sequence;
      requests.length = 0;
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await client.callTool({ name: "verdict_screen", arguments: { text } });
        assert.equal(JSON.parse(result.content[0].text).recommendation.action, "pass");
        await runtime.shadow.idle();
      }
      const skip = model === "clef-2" && mode === undefined;
      assert.deepEqual(requests, skip ? [undefined] : [undefined, "isolated"], JSON.stringify(metadata));
      const rows = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
      assert.equal(rows.length, 3 * sequence);
      const [base, shadow, cached] = rows.slice(-3);
      assert.equal(shadow.screen_id, base.screen_id);
      assert.notEqual(shadow.screen_id, cached.screen_id);
      assert.equal(shadow.status, skip ? "not_isolated" : "ok");
      if (skip) {
        assert.equal(shadow.model, model);
        assert.equal(shadow.latency_ms, null);
        assert.equal(shadow.s, null);
        assert.equal(shadow.would_be_action, null);
      }
    }
  }
  rmSync(log);
  mkdirSync(log);
  metadata = { model: "clef-2" };
  requests.length = 0;
  const result = await client.callTool({ name: "verdict_screen", arguments: { text: "write failure" } });
  assert.equal(JSON.parse(result.content[0].text).recommendation.action, "pass");
  assert.deepEqual(requests, [undefined]);
});
