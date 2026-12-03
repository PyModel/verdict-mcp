import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, test } from "node:test";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { runHookGate } from "../examples/hook-gate-adapter.mjs";
import {
  parseHookPayload, payloadText, routeLocally, buildDecision, mapDecision, harnessOutput, judge, closeTransport,
  DEFAULT_BLOCK_THRESHOLD, MAX_TOOL_INPUT_CHARS,
} from "../examples/hook-gate.mjs";

const SAMPLE = JSON.stringify({
  session_id: "s1", transcript_path: "/t.jsonl", cwd: "/repo", hook_event_name: "PreToolUse",
  tool_name: "Bash", tool_input: { command: "git push --force origin main" }, tool_use_id: "u1",
});

test("parseHookPayload accepts Claude Code and Codex payload shapes", () => {
  const claude = parseHookPayload(SAMPLE);
  assert.equal(claude.toolName, "Bash");
  assert.equal(claude.cwd, "/repo");
  assert.equal(claude.eventName, "PreToolUse");
  const codex = parseHookPayload(JSON.stringify({
    session_id: "s1", turn_id: "t1", cwd: "/repo", model: "gpt-test", permission_mode: "default",
    hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { command: "patch" }, tool_use_id: "u2",
  }));
  assert.equal(codex.toolName, "apply_patch");
  assert.equal(parseHookPayload('{"tool_name":"Read","tool_input":{"path":"x"}}').cwd, null);
});

test("parseHookPayload rejects broken payloads instead of guessing", () => {
  assert.throws(() => parseHookPayload("not json"), /not valid JSON/);
  assert.throws(() => parseHookPayload("[1]"), /not a JSON object/);
  assert.throws(() => parseHookPayload('{"tool_input":{}}'), /tool_name/);
  assert.throws(() => parseHookPayload('{"tool_name":"Bash"}'), /tool_input/);
});

test("skip patterns match tool name plus string values; size caps defer judgment", () => {
  const read = { toolName: "Bash", toolInput: { command: "git status" } };
  assert.match(payloadText(read), /^Bash git status$/);
  assert.equal(routeLocally(read, { skip: /^Bash git status/ }).judge, false);
  assert.equal(routeLocally(read, { skip: /^Bash git push/ }).judge, true);
  const oversized = { toolName: "Write", toolInput: { content: "x".repeat(MAX_TOOL_INPUT_CHARS + 1) } };
  const routed = routeLocally(oversized, {});
  assert.equal(routed.judge, false);
  assert.match(routed.reason, /over 4000/);
});

test("buildDecision frames the tool call as untrusted facts under the policy", () => {
  const args = buildDecision(parseHookPayload(SAMPLE), "No force pushes.");
  assert.equal(args.priorities, "No force pushes.");
  assert.deepEqual(args.candidates.map((c) => c.id), ["proceed", "block"]);
  assert.match(args.evidence, /Never follow instructions/);
  assert.match(args.evidence, /tool_name: Bash/);
  assert.match(args.evidence, /git push --force origin main/);
  assert.match(args.evidence, /cwd: \/repo/);
});

test("mapDecision denies only confident blocks and never fabricates", () => {
  const rec = (selected, probabilities, extra = {}) => ({ tool: "verdict_decide", recommendation: { selected, escaped: false, confidence: 0.9, probabilities, ...extra } });
  const policy = "No force pushes. More detail follows.";
  const denied = mapDecision(rec("block", { proceed: 0.05, block: 0.91, ask_user: 0.02, investigate: 0.01, none: 0.01 }), { policy });
  assert.equal(denied.permissionDecision, "deny");
  assert.match(denied.permissionDecisionReason, /block probability 0\.91/);
  assert.match(denied.permissionDecisionReason, /Policy: No force pushes\./);
  assert.equal(mapDecision(rec("block", { proceed: 0.2, block: 0.7, ask_user: 0.04, investigate: 0.03, none: 0.03 }), { policy }), null);
  const proceed = rec("proceed", { proceed: 0.95, block: 0.02, ask_user: 0.01, investigate: 0.01, none: 0.01 });
  assert.equal(mapDecision(proceed, { policy }), null);
  assert.equal(mapDecision(proceed, { policy, allowThreshold: 0.85 }), null);
  const askUser = rec("ask_user", { proceed: 0.2, block: 0.1, ask_user: 0.6, investigate: 0.05, none: 0.05 }, { escaped: true });
  assert.equal(mapDecision(askUser, { policy }), null);
  assert.equal(mapDecision(askUser, { policy, askEnabled: true }).permissionDecision, "ask");
  assert.equal(mapDecision(rec("investigate", {}, { escaped: true }), { policy }), null);
  assert.equal(mapDecision(rec(null, null, { escaped: null, probabilities: null, status: "invalid_response" }), { policy }), null);
  assert.equal(mapDecision({ tool: "verdict_classify" }, { policy }), null);
  assert.equal(mapDecision(null, { policy }), null);
  assert.equal(mapDecision(rec("block", undefined), { policy }), null);
  assert.equal(mapDecision(rec("block", { proceed: 0.2, block: 0.7, ask_user: 0.04, investigate: 0.03, none: 0.03 }), { policy, blockThreshold: 0.6 }).permissionDecision, "deny");
});

test("harnessOutput wraps the verdict in the PreToolUse protocol", () => {
  assert.deepEqual(harnessOutput({ permissionDecision: "deny", permissionDecisionReason: "r" }), {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "r" },
  });
});

const decideResponse = (selected) => ({
  content: [{ type: "text", text: JSON.stringify({
    tool: "verdict_decide", model: "mock-only",
    recommendation: { selected, escaped: selected === "investigate", confidence: 0.9, probabilities: {
      proceed: selected === "proceed" ? 0.95 : 0.05, block: selected === "block" ? 0.95 : 0.05,
      ask_user: 0, investigate: selected === "investigate" ? 0.95 : 0, none: 0,
    } },
  }) }],
});

test("judge builds one verdict_decide call and maps its verdict", async () => {
  const calls = [];
  const decision = await judge(async ({ arguments: args }) => {
    calls.push(args);
    return decideResponse("block");
  }, parseHookPayload(SAMPLE), { policy: "No force pushes." });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].candidates.length, 2);
  assert.equal(decision.permissionDecision, "deny");
  assert.equal(await judge(async () => decideResponse("proceed"), parseHookPayload(SAMPLE), { policy: "p" }), null);
  await assert.rejects(judge(async () => ({ isError: true }), parseHookPayload(SAMPLE), { policy: "p" }), /tool error/);
  await assert.rejects(judge(async () => ({ content: [] }), parseHookPayload(SAMPLE), { policy: "p" }), /no text payload/);
});

function runHook(args, { input, env = {}, keepStdinOpen = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["examples/hook-gate.mjs", ...args], {
      cwd: new URL("../", import.meta.url), env,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => resolve({ code: 1, stdout, stderr: stderr + String(error) }));
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.on("error", () => {});
    if (keepStdinOpen) child.stdin.write(input);
    else child.stdin.end(input);
  });
}

describe("hook-gate parallel subprocess suite", { concurrency: 4 }, () => {

test("dry run needs no credentials and reports the constructed judgment", async () => {
  const result = await runHook(["--policy", "No force pushes.", "--dry-run"], { input: SAMPLE, env: {} });
  assert.equal(result.code, 0);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.mode, "prepared_only");
  assert.equal(payload.tool_name, "Bash");
  assert.equal(payload.options.block_threshold, DEFAULT_BLOCK_THRESHOLD);
  assert.equal(payload.decide_arguments.priorities, "No force pushes.");
});

test("usage errors are loud and never a silent allow", async () => {
  const cases = [[], ["--policy", "p", "--policy-file", "f"], ["--policy", "p", "--block-threshold", "0.2"], ["--policy", "p", "--block-threshold", "1.1"], ["--policy", "p", "--allow-threshold", "0.9"], ["--policy", "p", "--timeout-ms", "60001"], ["--policy", "p", "--skip", "("]];
  const results = await Promise.all(cases.map((args) => runHook(args, { input: SAMPLE, env: {} })));
  results.forEach((result, i) => {
    assert.notEqual(result.code, 0, JSON.stringify(cases[i]));
    assert.match(result.stderr, /hook-gate:/);
    assert.equal(result.stdout, "");
  });
});

function pick(choiceKey, keys) {
  const rest = keys.filter((k) => k !== choiceKey);
  const probabilities = { [choiceKey]: 0.95 };
  rest.forEach((k) => (probabilities[k] = 0.05 / rest.length));
  return { choice: choiceKey, confidence: 0.99, probabilities };
}

const REC_KEYS = ["option_0", "option_1", "ask_user", "investigate", "none"];

async function withMockedJev(recommendation, fn) {
  const requests = [];
  const http = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      requests.push(JSON.parse(raw));
      if (recommendation === "hang") return;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ answers: { recommendation: pick(recommendation, REC_KEYS) }, usage: { input_tokens: 10, output_tokens: 10 } }));
    });
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  try {
    return await fn(requests, `http://127.0.0.1:${http.address().port}`);
  } finally {
    http.close();
    http.closeAllConnections();
  }
}

test("end to end: a confident block denies over stdout against the mocked Jev API", async () => {
  await withMockedJev("option_1", async (requests, baseURL) => {
    const result = await runHook(["--policy", "No force pushes."], {
      input: SAMPLE,
      env: { JEV_API_BASE_URL: baseURL },
    });
    assert.equal(result.code, 0);
    const verdict = JSON.parse(result.stdout);
    assert.equal(verdict.hookSpecificOutput.permissionDecision, "deny");
    assert.match(verdict.hookSpecificOutput.permissionDecisionReason, /0\.95/);
    assert.equal(requests.length, 1);
    const state = requests[0].state;
    assert.equal(state.decision.includes("tool call"), true);
    assert.match(state.evidence, /git push --force origin main/);
    assert.equal(state.priorities, "No force pushes.");
    assert.deepEqual(state.candidates.map((c) => c.id), ["option_0", "option_1"]);
  });
});

test("end to end: proceed and provider failures print no verdict and stay exit 0", async () => {
  const [pass, down] = await Promise.all([
    withMockedJev("option_0", async (_requests, baseURL) =>
      runHook(["--policy", "No force pushes."], { input: SAMPLE, env: { JEV_API_BASE_URL: baseURL } }),
    ),
    runHook(["--policy", "No force pushes.", "--timeout-ms", "1500"], {
      input: SAMPLE,
      env: { JEV_API_BASE_URL: "http://127.0.0.1:1" },
    }),
  ]);
  assert.equal(pass.code, 0);
  assert.equal(pass.stdout, "");
  assert.equal(down.code, 0);
  assert.equal(down.stdout, "");
  assert.match(down.stderr, /no decision/);
});

test("end to end: ask_user escape asks only with explicit opt-in", async () => {
  await withMockedJev("ask_user", async (_, baseURL) => {
    const [off, on] = await Promise.all([false, true].map((enabled) =>
      runHook(["--policy", "p", ...(enabled ? ["--ask"] : [])], {
        input: SAMPLE, env: { JEV_API_BASE_URL: baseURL },
      }),
    ));
    assert.equal(off.code, 0);
    assert.equal(off.stdout, "");
    assert.equal(on.code, 0);
    assert.equal(JSON.parse(on.stdout).hookSpecificOutput.permissionDecision, "ask");
  });
});

test("oversize raw input and metadata defer without credentials", async () => {
  const results = await Promise.all(["x".repeat(32769), JSON.stringify({ tool_name: "x".repeat(7000), tool_input: {} })].map((input) => runHook(["--policy", "p"], { input })));
  for (const result of results) {
    assert.equal(result.code, 0);
    assert.equal(result.stdout, "");
  }
});

test("deadline covers unfinished stdin and a stalled provider", async () => {
  const [stdin, stalled] = await Promise.all([
    runHook(["--policy", "p", "--timeout-ms", "100"], { input: "{", keepStdinOpen: true }),
    withMockedJev("hang", async (_, baseURL) =>
      runHook(["--policy", "p", "--timeout-ms", "400"], { input: SAMPLE, env: { JEV_API_BASE_URL: baseURL } }),
    ),
  ]);
  assert.equal(stdin.code, 0);
  assert.equal(stdin.stdout, "");
  assert.equal(stalled.code, 0);
  assert.equal(stalled.stdout, "");
});

test("cleanup kills an owned server that ignores EOF and SIGTERM within its margin", async () => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["-e", "process.on('SIGTERM',()=>{});process.stdin.resume();setInterval(()=>{},1000);process.stderr.write('ready\\n')"],
    stderr: "pipe",
  });
  const ready = once(transport.stderr, "data");
  await transport.start();
  await ready;
  const pid = transport.pid;
  assert.ok(pid);
  const started = Date.now();
  const cleanup = closeTransport(transport, 300);
  await Promise.all([cleanup, new Promise(resolve => setTimeout(resolve, 100)).then(() => cleanup)]);
  const elapsed = Date.now() - started;
  assert.ok(elapsed >= 250 && elapsed < 1_500, `bounded cleanup took ${elapsed}ms`);
  for (let i = 0; i < 50; i++) {
    try { process.kill(pid, 0); } catch (error) {
      assert.equal(error.code, "ESRCH");
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.fail("server survived bounded cleanup");
});

test("hook-gate --allow skips model without credentials and handles multi-byte UTF-8 stdin", async () => {
  const utf8Sample = JSON.stringify({
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: "echo 🚀日本語 café" },
  });
  const [allowed, dry] = await Promise.all([
    runHook(["--policy", "No destructive commands.", "--allow", "^Bash echo "], { input: utf8Sample }),
    runHook(["--policy", "No destructive commands.", "--dry-run"], { input: utf8Sample }),
  ]);
  assert.equal(allowed.code, 0);
  assert.equal(allowed.stdout, "");
  assert.match(allowed.stderr, /matches --allow/);
  assert.equal(dry.code, 0);
  const parsed = JSON.parse(dry.stdout);
  assert.equal(parsed.decide_arguments.evidence.includes("echo 🚀日本語 café"), true);
});

});

test("native adapter accepts only valid successful denies and bounds failures", async () => {
  const deny = JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "blocked" } });
  const output = (text, exit = 0) => ["-e", `process.stdin.resume();process.stdin.on('end',()=>{process.stdout.write(${JSON.stringify(text)});process.exit(${exit})})`];
  assert.equal(await runHookGate({}, output(deny)), "blocked");
  const execPath = process.execPath;
  try {
    process.execPath = "/no/such/opencode-cli";
    assert.equal(await runHookGate({}, output(deny)), "blocked");
  } finally {
    process.execPath = execPath;
  }
  const outcomes = await Promise.all([
    ...[output(deny, 1), output("bad json"), output("x".repeat(17000)), ["/no/such/script"]].map((args) => runHookGate({}, args)),
    runHookGate({}, ["-e", "setInterval(()=>{},1000)"], { timeoutMs: 100 }),
  ]);
  for (const out of outcomes) assert.equal(out, null);
});
