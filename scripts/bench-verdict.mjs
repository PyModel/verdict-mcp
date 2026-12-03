import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { loadImages } from "../packages/verdict-mcp/dist/images.js";
import { closeRegexWorkers, marginOf, runRegex, runRegexBatch } from "../packages/verdict-mcp/dist/lib.js";
import { createVerdictRuntime } from "../packages/verdict-mcp/dist/provider.js";
import { resolveTransport } from "../packages/verdict-mcp-agent-tools/dist/index.js";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const binPath = join(repoRoot, "packages/verdict-mcp/dist/index.js");
const hookPath = join(repoRoot, "packages/verdict-mcp/examples/hook-gate.mjs");
const liveUrl = process.env.JEV_API_BASE_URL?.trim();

function stats(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const pick = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  return { n: s.length, p50: Number(pick(0.5).toFixed(3)), p95: Number(pick(0.95).toFixed(3)), mean: Number(mean.toFixed(3)) };
}

async function bench(fn, { warmup = 2, runs = 10 } = {}) {
  for (let i = 0; i < warmup; i++) await fn();
  const samples = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    await fn();
    samples.push(performance.now() - t0);
  }
  return stats(samples);
}

function runChild(cmd, args, { input = null, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: repoRoot, env: { PATH: process.env.PATH, ...env } });
    let out = "";
    let err = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out, err }));
    if (input !== null) child.stdin.end(input);
    else child.stdin.end();
  });
}

async function benchExtract() {
  const smallDoc = "price $123.45 date 2026-12-03 id abc-999 version 1.2.3 ".repeat(8);
  const largeDoc = smallDoc.repeat(110).slice(0, 50_000);
  const distinct32 = Array.from({ length: 32 }, (_, i) => `(?:price|date|id|version|k${i})\\s+\\S+`);
  const repeated32 = Array.from({ length: 32 }, () => `\\$\\d+\\.\\d{2}`);
  const runSerial = async (doc, patterns) => {
    const out = [];
    for (const pattern of patterns) out.push(await runRegex(doc, pattern, "g"));
    return out;
  };
  const runBatch = (doc, patterns) => runRegexBatch(doc, patterns.map((pattern) => ({ pattern, flags: "g" })));
  try {
    return {
      extract_1_small: await bench(() => runSerial(smallDoc, [distinct32[0]]), { warmup: 2, runs: 15 }),
      extract_32_distinct_small: await bench(() => runSerial(smallDoc, distinct32), { warmup: 2, runs: 10 }),
      extract_32_distinct_50kb: await bench(() => runSerial(largeDoc, distinct32), { warmup: 2, runs: 10 }),
      extract_32_repeated_50kb: await bench(() => runSerial(largeDoc, repeated32), { warmup: 2, runs: 10 }),
      extract_1_small_batch: await bench(() => runBatch(smallDoc, [distinct32[0]]), { warmup: 2, runs: 15 }),
      extract_32_distinct_small_batch: await bench(() => runBatch(smallDoc, distinct32), { warmup: 2, runs: 15 }),
      extract_32_distinct_50kb_batch: await bench(() => runBatch(largeDoc, distinct32), { warmup: 2, runs: 15 }),
      extract_32_repeated_50kb_batch: await bench(() => runBatch(largeDoc, repeated32), { warmup: 2, runs: 15 }),
    };
  } finally {
    closeRegexWorkers();
  }
}

async function benchImages() {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const payload = Buffer.concat([pngHeader, Buffer.alloc(2_500_000 - pngHeader.length, 0x41)]);
  const dataUrl = `data:image/png;base64,${payload.toString("base64")}`;
  const urls = Array(8).fill(dataUrl);
  const dir = mkdtempSync(join(tmpdir(), "verdict-bench-img-"));
  const paths = Array.from({ length: 8 }, (_, i) => {
    const p = join(dir, `img_${i}.png`);
    writeFileSync(p, payload);
    return p;
  });
  try {
    return {
      images_8x2_5mb_dataurl: await bench(() => loadImages(urls, { readFilePaths: false }), { warmup: 2, runs: 10 }),
      images_8x2_5mb_files: await bench(() => loadImages(paths, { readFilePaths: true }), { warmup: 2, runs: 10 }),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function benchCliAndHook() {
  const version = await bench(() => runChild(process.execPath, [binPath, "--version"]), { warmup: 1, runs: 10 });
  const stdioBoot = await bench(async () => {
    const client = new Client({ name: "bench", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [binPath],
      env: { PATH: process.env.PATH, JEV_API_BASE_URL: "http://127.0.0.1:1" },
    });
    await client.connect(transport);
    await client.listTools();
    await client.close();
  }, { warmup: 1, runs: 6 });

  const mock = createHttpServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        answers: {
          recommendation: {
            choice: "option_0",
            confidence: 0.99,
            probabilities: { option_0: 0.96, option_1: 0.01, ask_user: 0.01, investigate: 0.01, none: 0.01 },
          },
        },
        usage: { input_tokens: 10, output_tokens: 5 },
      }));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${mock.address().port}/v1/systemone`;
  const sample = JSON.stringify({
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: "git status" },
    cwd: repoRoot,
  });
  try {
    const hookJudged = await bench(
      () => runChild(process.execPath, [hookPath, "--policy", "No destructive commands."], { input: sample, env: { JEV_API_BASE_URL: url } }),
      { warmup: 1, runs: 6 },
    );
    const hookSkip = await bench(
      () => runChild(process.execPath, [hookPath, "--policy", "No destructive commands.", "--skip", "^Bash git status"], { input: sample }),
      { warmup: 1, runs: 8 },
    );
    const hookAllow = await bench(
      () => runChild(process.execPath, [hookPath, "--policy", "No destructive commands.", "--allow", "^Bash git status"], { input: sample }),
      { warmup: 1, runs: 8 },
    );
    return { cli_version: version, cli_stdio_boot_list: stdioBoot, hook_gate_judged_mock: hookJudged, hook_gate_skip: hookSkip, hook_gate_allow: hookAllow };
  } finally {
    mock.closeAllConnections();
    await new Promise((r) => mock.close(r));
  }
}

async function benchLocalTransportAndProjection() {
  const answers = {};
  const probs = {};
  for (let c = 0; c < 125; c++) probs[`c${c}`] = c === 0 ? 0.9 : 0.1 / 124;
  for (let i = 0; i < 64; i++) answers[`i${i}`] = { type: "choice", choice: "c0", confidence: 0.95, probabilities: probs };
  const payload = JSON.stringify({ answers, usage: { input_tokens: 500, output_tokens: 100 }, model: "mock" });
  let upstreamCount = 0;
  const mock = createHttpServer((req, res) => {
    upstreamCount++;
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(payload);
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${mock.address().port}/v1/systemone`;
  const transport = resolveTransport({ JEV_API_BASE_URL: url });
  const runtime = createVerdictRuntime({ JEV_API_BASE_URL: url }, { cacheTtlMs: 60_000 });
  const sfRuntime = createVerdictRuntime({ JEV_API_BASE_URL: url });
  const signal = new AbortController().signal;
  try {
    const localDecode = await bench(
      () => transport.ask({ state: { s: 1 }, questions: { q: { type: "noul" } }, model: "jev-latest", signal }),
      { warmup: 3, runs: 30 },
    );
    const marginBench = await bench(() => {
      let acc = 0;
      for (let i = 0; i < 64; i++) acc += marginOf(probs);
      return acc;
    }, { warmup: 5, runs: 100 });
    await runtime.ask({ s: "cached" }, { q: { type: "noul" } }, signal);
    const cacheHit = await bench(() => runtime.ask({ s: "cached" }, { q: { type: "noul" } }, signal), { warmup: 5, runs: 50 });
    const beforeSf = upstreamCount;
    const singleflight16 = await bench(
      () => Promise.all(Array.from({ length: 16 }, () => sfRuntime.ask({ s: "sf" }, { q: { type: "noul" } }, signal))),
      { warmup: 2, runs: 10 },
    );
    const sfCalls = upstreamCount - beforeSf;
    return {
      local_transport_125x64_decode: localDecode,
      margin_64x125: marginBench,
      runtime_cache_hit: cacheHit,
      runtime_singleflight_16_concurrent: { ...singleflight16, total_upstream_calls_across_12_batches: sfCalls },
    };
  } finally {
    runtime.close();
    sfRuntime.close();
    mock.closeAllConnections();
    await new Promise((r) => mock.close(r));
  }
}

async function benchLive() {
  if (!liveUrl) return null;
  const transport = resolveTransport({ JEV_API_BASE_URL: liveUrl });
  const signal = new AbortController().signal;
  const doc = "Invoice #4821 dated 2026-11-15 for PyModel LLC. Total due: $4,250.00 USD. Net 30 terms. ".repeat(60);
  const auditQuestions = {};
  for (let i = 0; i < 12; i++) {
    auditQuestions[`q_${i}`] = {
      type: "noul",
      instructions: `Check ${i}: Does the invoice state amount $${4250 + i}?`,
      criteria: { true: "stated", false: "not stated" },
    };
  }
  const tSep0 = performance.now();
  await transport.ask({ state: { doc }, questions: auditQuestions, model: "jev-latest", signal, mode: "separate" });
  const sepMs = Number((performance.now() - tSep0).toFixed(1));
  const tIso0 = performance.now();
  await transport.ask({ state: { doc }, questions: auditQuestions, model: "jev-latest", signal, mode: "isolated" });
  const isoMs = Number((performance.now() - tIso0).toFixed(1));

  const cachedRuntime = createVerdictRuntime({ JEV_API_BASE_URL: liveUrl }, { cacheTtlMs: 60_000 });
  const sfRuntime = createVerdictRuntime({ JEV_API_BASE_URL: liveUrl });
  const singleQ = { q: { type: "noul", instructions: "Is the invoice amount $4,250.00?", criteria: { true: "yes", false: "no" } } };
  try {
    const tCold0 = performance.now();
    await cachedRuntime.ask({ doc }, singleQ, signal, [], undefined, "isolated");
    const coldMs = Number((performance.now() - tCold0).toFixed(2));
    const cacheHits = await bench(() => cachedRuntime.ask({ doc }, singleQ, signal, [], undefined, "isolated"), { warmup: 2, runs: 20 });

    const tSf0 = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => sfRuntime.ask({ doc }, singleQ, signal, [], undefined, "isolated")));
    const sf8Ms = Number((performance.now() - tSf0).toFixed(1));

    return {
      live_url: liveUrl,
      multi_q12_5kb_separate_ms: sepMs,
      multi_q12_5kb_isolated_ms: isoMs,
      live_single_cold_ms: coldMs,
      live_single_cache_hit_ms: cacheHits,
      live_singleflight_8_concurrent_ms: sf8Ms,
    };
  } finally {
    cachedRuntime.close();
    sfRuntime.close();
  }
}

const report = {
  node: process.version,
  platform: `${process.platform}-${process.arch}`,
  timestamp: new Date().toISOString(),
  extract: await benchExtract(),
  images: await benchImages(),
  cli_hook: await benchCliAndHook(),
  transport_cpu: await benchLocalTransportAndProjection(),
  live: await benchLive(),
};

console.log(JSON.stringify(report, null, 2));
