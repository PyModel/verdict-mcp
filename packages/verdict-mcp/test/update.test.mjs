import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  fetchLatestVersion,
  isNewerVersion,
  localCheckoutRoot,
  parseSemver,
  runUpgrade,
  scheduleUpdateCheck,
  shouldCheckForUpdates,
  updateCachePath,
} from "../dist/update.js";

const binPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function withRegistry(handler, fn) {
  const server = createServer(handler);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/@pymodel/verdict-mcp/latest`;
  try {
    return await fn(url);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

describe("update check and upgrade", { concurrency: 4 }, () => {

test("property: semver comparison is irreflexive, asymmetric, transitive, and rejects malformed versions", () => {
  const rng = makeRng(7001);
  const randVer = () => {
    const maj = Math.floor(rng() * 5);
    const min = Math.floor(rng() * 10);
    const pat = Math.floor(rng() * 10);
    const pre = rng() < 0.35 ? `-${rng() < 0.5 ? "alpha" : "rc"}.${Math.floor(rng() * 12)}` : "";
    const build = rng() < 0.2 ? "+build.42" : "";
    return `${maj}.${min}.${pat}${pre}${build}`;
  };
  for (let i = 0; i < 300; i++) {
    const a = randVer(), b = randVer(), c = randVer();
    assert.equal(isNewerVersion(a, a), false);
    if (isNewerVersion(a, b)) assert.equal(isNewerVersion(b, a), false);
    if (isNewerVersion(a, b) && isNewerVersion(b, c)) assert.equal(isNewerVersion(a, c), true);
  }
  const ordered = ["0.7.0-alpha.2", "0.7.0-alpha.10", "0.7.0-beta.1", "0.7.0-rc.1", "0.7.0-rc.2", "0.7.0", "0.7.1", "0.8.0", "1.0.0"];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = 0; j < ordered.length; j++) {
      assert.equal(isNewerVersion(ordered[j], ordered[i]), j > i, `${ordered[j]} > ${ordered[i]}`);
    }
  }
  for (const bad of ["", "latest", "1.2", "1.2.x", "1.2.3-", "1.2.3-a..b", "NaN.0.0", "-1.0.0", null, undefined, 123]) {
    assert.equal(parseSemver(bad), null);
    assert.equal(isNewerVersion(bad, "0.7.0"), false);
    assert.equal(isNewerVersion("0.7.0", bad), false);
  }
});

test("shouldCheckForUpdates respects opt-out flags, CI, and NODE_ENV=test", () => {
  assert.equal(shouldCheckForUpdates({}), true);
  assert.equal(shouldCheckForUpdates({ CI: "false" }), true);
  assert.equal(shouldCheckForUpdates({ VERDICT_MCP_NO_UPDATE_CHECK: "1" }), false);
  assert.equal(shouldCheckForUpdates({ VERDICT_MCP_NO_UPDATE_CHECK: "true" }), false);
  assert.equal(shouldCheckForUpdates({ VERDICT_MCP_UPDATE_CHECK: "0" }), false);
  assert.equal(shouldCheckForUpdates({ VERDICT_MCP_UPDATE_CHECK: "false" }), false);
  assert.equal(shouldCheckForUpdates({ CI: "true" }), false);
  assert.equal(shouldCheckForUpdates({ CI: "1" }), false);
  assert.equal(shouldCheckForUpdates({ NODE_ENV: "test" }), false);
  assert.equal(updateCachePath({ VERDICT_MCP_UPDATE_CACHE: "/tmp/custom.json" }), "/tmp/custom.json");
  assert.equal(updateCachePath({ XDG_CACHE_HOME: "/tmp/xdg" }), "/tmp/xdg/verdict-mcp/update-check.json");
});

test("scheduleUpdateCheck caches for 24h, emits stderr notice on newer version, and skips network on cache hit", async () => {
  const dir = mkdtempSync(join(tmpdir(), "verdict-upd-"));
  const cachePath = join(dir, "update-check.json");
  let hits = 0;
  try {
    await withRegistry((_req, res) => {
      hits++;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: "0.9.0" }));
    }, async (registryUrl) => {
      const env = { VERDICT_MCP_UPDATE_CACHE: cachePath, VERDICT_MCP_UPDATE_REGISTRY_URL: registryUrl };
      const lines1 = [];
      let resolve1;
      const done1 = new Promise((r) => { resolve1 = r; });
      const stop1 = scheduleUpdateCheck("0.7.0", { env, delayMs: 5, write: (s) => { lines1.push(s); resolve1(); } });
      await done1;
      stop1();
      assert.equal(hits, 1);
      assert.match(lines1.join(""), /0\.7\.0 -> 0\.9\.0/);
      assert.match(lines1.join(""), /verdict-mcp --upgrade/);
      const saved = JSON.parse(readFileSync(cachePath, "utf8"));
      assert.equal(saved.latest, "0.9.0");

      const lines2 = [];
      let resolve2;
      const done2 = new Promise((r) => { resolve2 = r; });
      const stop2 = scheduleUpdateCheck("0.7.0", { env, delayMs: 5, write: (s) => { lines2.push(s); resolve2(); } });
      await done2;
      stop2();
      assert.equal(hits, 1);
      assert.match(lines2.join(""), /0\.7\.0 -> 0\.9\.0/);

      const lines3 = [];
      const stop3 = scheduleUpdateCheck("0.9.0", { env, delayMs: 5, write: (s) => lines3.push(s) });
      await new Promise((r) => setTimeout(r, 30));
      stop3();
      assert.equal(hits, 1);
      assert.equal(lines3.length, 0);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scheduleUpdateCheck fails silently offline, on oversized or bad responses, and honors cancel", async () => {
  const dir = mkdtempSync(join(tmpdir(), "verdict-upd-err-"));
  const cachePath = join(dir, "update-check.json");
  try {
    let hits = 0;
    await withRegistry((req, res) => {
      hits++;
      if (req.url === "/oversize") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ version: "0.9.0", pad: "x".repeat(70_000) }));
        return;
      }
      res.writeHead(500).end("registry error");
    }, async (baseUrl) => {
      const root = baseUrl.replace("/@pymodel/verdict-mcp/latest", "");
      assert.equal(await fetchLatestVersion(`${root}/oversize`), null);
      assert.equal(await fetchLatestVersion(baseUrl), null);

      const hitsBeforeCancel = hits;
      const stop = scheduleUpdateCheck("0.7.0", {
        env: { VERDICT_MCP_UPDATE_CACHE: cachePath, VERDICT_MCP_UPDATE_REGISTRY_URL: baseUrl },
        delayMs: 50,
      });
      stop();
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(hits, hitsBeforeCancel);
    });

    const lines = [];
    const stopOffline = scheduleUpdateCheck("0.7.0", {
      env: { VERDICT_MCP_UPDATE_CACHE: join(dir, "no-dir", "sub", "c.json"), VERDICT_MCP_UPDATE_REGISTRY_URL: "http://127.0.0.1:1/latest" },
      delayMs: 5,
      timeoutMs: 200,
      write: (s) => lines.push(s),
    });
    await new Promise((r) => setTimeout(r, 60));
    stopOffline();
    assert.equal(lines.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("localCheckoutRoot detects git checkouts and ignores node_modules installs even under a git dir", async () => {
  const dir = mkdtempSync(join(tmpdir(), "verdict-checkout-"));
  try {
    mkdirSync(join(dir, ".git"), { recursive: true });
    const repoEntry = join(dir, "packages", "verdict-mcp", "dist", "index.js");
    mkdirSync(join(dir, "packages", "verdict-mcp", "dist"), { recursive: true });
    writeFileSync(repoEntry, "");
    const found = await localCheckoutRoot(repoEntry);
    assert.ok(found && found.endsWith(dir.split("/").pop()));

    const nmEntry = join(dir, "lib", "node_modules", "@pymodel", "verdict-mcp", "dist", "index.js");
    mkdirSync(join(dir, "lib", "node_modules", "@pymodel", "verdict-mcp", "dist"), { recursive: true });
    writeFileSync(nmEntry, "");
    assert.equal(await localCheckoutRoot(nmEntry), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("runUpgrade handles up-to-date, --check, local checkout, global install, and registry failures", async () => {
  const dir = mkdtempSync(join(tmpdir(), "verdict-upgrade-"));
  const cachePath = join(dir, "cache.json");
  const fakeGlobalEntry = join(dir, "node_modules", "@pymodel", "verdict-mcp", "dist", "index.js");
  mkdirSync(join(dir, "node_modules", "@pymodel", "verdict-mcp", "dist"), { recursive: true });
  writeFileSync(fakeGlobalEntry, "");
  try {
    await withRegistry((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: "0.9.0" }));
    }, async (registryUrl) => {
      const env = { VERDICT_MCP_UPDATE_CACHE: cachePath, VERDICT_MCP_UPDATE_REGISTRY_URL: registryUrl };

      let out = "";
      assert.equal(await runUpgrade("0.9.0", { env, entryPath: fakeGlobalEntry, write: (s) => { out += s; } }), 0);
      assert.match(out, /already up to date/);

      out = "";
      let installed = 0;
      assert.equal(await runUpgrade("0.7.0", { env, checkOnly: true, entryPath: fakeGlobalEntry, write: (s) => { out += s; }, install: async () => { installed++; return 0; } }), 0);
      assert.match(out, /update available: 0\.7\.0 -> 0\.9\.0/);
      assert.equal(installed, 0);

      out = "";
      assert.equal(await runUpgrade("0.7.0", { env, entryPath: binPath, write: (s) => { out += s; }, install: async () => { installed++; return 0; } }), 0);
      assert.match(out, /local checkout/);
      assert.equal(installed, 0);

      out = "";
      assert.equal(await runUpgrade("0.7.0", { env, entryPath: fakeGlobalEntry, write: (s) => { out += s; }, install: async () => { installed++; return 0; } }), 0);
      assert.equal(installed, 1);
      assert.match(out, /upgraded to 0\.9\.0/);

      out = "";
      assert.equal(await runUpgrade("0.7.0", { env, entryPath: fakeGlobalEntry, write: (s) => { out += s; }, install: async () => 1 }), 1);
      assert.match(out, /upgrade failed/);
    });

    let errOut = "";
    assert.equal(await runUpgrade("0.7.0", {
      env: { VERDICT_MCP_UPDATE_CACHE: cachePath, VERDICT_MCP_UPDATE_REGISTRY_URL: "http://127.0.0.1:1/latest" },
      timeoutMs: 300,
      write: (s) => { errOut += s; },
    }), 1);
    assert.match(errOut, /could not check npm registry/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI --upgrade --check runs end to end against a local mock registry", async () => {
  const dir = mkdtempSync(join(tmpdir(), "verdict-cli-upd-"));
  try {
    await withRegistry((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: "99.0.0" }));
    }, async (registryUrl) => {
      const stdout = await new Promise((resolve, reject) => {
        execFile(process.execPath, [binPath, "--upgrade", "--check"], {
          env: {
            PATH: process.env.PATH ?? "",
            VERDICT_MCP_UPDATE_REGISTRY_URL: registryUrl,
            VERDICT_MCP_UPDATE_CACHE: join(dir, "cache.json"),
          },
          timeout: 10_000,
        }, (err, out, stderr) => {
          if (err) reject(new Error(`${err.message}: ${stderr}`));
          else resolve(out);
        });
      });
      assert.match(stdout, /update available: .* -> 99\.0\.0/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

});
