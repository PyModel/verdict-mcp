import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const rootEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

const CHILD_PROGRAM = `
  for (const spec of ["@pymodel/verdict-mcp", "@pymodel/verdict-mcp/server"]) {
    const m = await import(spec);
    if (typeof m.createServer !== "function") process.exit(2);
    if (typeof m.MODEL !== "string" || !m.MODEL) process.exit(3);
    const a = m.createServer();
    const b = m.createServer();
    if (a === b || typeof a.registerTool !== "function" || typeof b.registerTool !== "function") process.exit(4);
  }
`;

test("the root and /server entries import without booting a transport", async () => {
  await new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      ["--input-type=module", "-e", CHILD_PROGRAM],
      { cwd: packageRoot, timeout: 15_000 },
      (error, _stdout, stderr) => {
        if (error) {
          const reason = { 2: "createServer missing", 3: "MODEL missing", 4: "createServer not a fresh-instance factory" }[error.code] ?? "import failed";
          return reject(new Error(`${reason}: ${stderr}`));
        }
        assert.doesNotMatch(stderr ?? "", /\[verdict-mcp\] ready/, "an import entry must not print the boot banner");
        resolve();
      },
    );
  });
});

test("the bin entry prints its version and help without booting", async () => {
  const pkg = JSON.parse(
    await import("node:fs/promises").then((fs) => fs.readFile(new URL("../package.json", import.meta.url), "utf8")),
  );
  const run = (args) =>
    new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [rootEntry, ...args],
        { cwd: packageRoot, timeout: 15_000 },
        (error, stdout, stderr) => {
          if (error) return reject(new Error(`${args.join(" ")} failed: ${stderr}`));
          resolve(stdout);
        },
      );
    });

  assert.equal((await run(["--version"])).trim(), pkg.version);
  assert.equal((await run(["-v"])).trim(), pkg.version);

  const help = await run(["--help"]);
  assert.match(help, /Usage:\n\s+verdict-mcp/);
  assert.match(help, /--upgrade/);
  assert.match(help, /VERDICT_MCP_NO_UPDATE_CHECK/);
  assert.match(help, /verdict_gate/);
  assert.match(help, /VERDICT_MCP_MODEL/);
  assert.doesNotMatch(help, /\[verdict-mcp\] ready/);
});

test("the built bin entry is executable", () => {
  accessSync(rootEntry, constants.X_OK);
});

test("the bin entry still boots and prints the ready banner", async () => {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [rootEntry], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, VERDICT_MCP_TRANSPORT: "stdio" },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.includes("[verdict-mcp] ready")) {
        child.kill("SIGTERM");
        resolve();
      }
    });
    child.on("error", reject);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`bin entry never became ready; stderr so far: ${stderr}`));
    }, 15_000);
    child.on("exit", () => clearTimeout(timer));
  });
});
