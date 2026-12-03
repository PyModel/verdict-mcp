import assert from "node:assert/strict";
import { test } from "node:test";
import { runChild } from "./bench-child.mjs";

test("a benchmark sample requires the child to exit successfully", async () => {
  await runChild(process.execPath, ["-e", "process.exit(0)"]);
  await assert.rejects(runChild(process.execPath, ["-e", "process.exit(19)"]), /exit code 19/);
});

test("a terminated child cannot produce a benchmark sample", { skip: process.platform === "win32" }, async () => {
  await assert.rejects(runChild(process.execPath, ["-e", "process.kill(process.pid, 'SIGTERM')"]), /SIGTERM/);
});
