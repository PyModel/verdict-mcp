// Entry-point split (#49): importing the package must register the tools
// without starting a transport; the bin entry (dist/index.js) keeps booting
// one when run. All no-boot assertions run in child processes bounded by a
// timeout, so a boot regression fails fast instead of hanging the suite.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const rootEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

// Exit codes distinguish failures inside the child so the assertion message
// names the defect, not just "child failed".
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

