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

test("property [5c9a081]: arbitrary nonzero exit codes and signals always reject in runChild", async () => {
  const codes = [1, 2, 7, 42, 127, 255];
  await Promise.all(codes.map((code) =>
    assert.rejects(runChild(process.execPath, ["-e", `process.exit(${code})`]), new RegExp(`exit code ${code}`)),
  ));
  if (process.platform !== "win32") {
    await Promise.all(["SIGTERM", "SIGKILL"].map((sig) =>
      assert.rejects(runChild(process.execPath, ["-e", `process.kill(process.pid, '${sig}')`]), new RegExp(sig)),
    ));
  }
});
