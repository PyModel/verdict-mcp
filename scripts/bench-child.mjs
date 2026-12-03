import { spawn } from "node:child_process";
import { basename } from "node:path";

export function runChild(cmd, args, { input, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: new URL("../", import.meta.url),
      env: { PATH: process.env.PATH, ...env },
      stdio: ["pipe", "ignore", "inherit"],
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${basename(args[0] ?? cmd)} failed: ${signal ?? `exit code ${code}`}`));
    });
    child.stdin.on("error", reject);
    child.stdin.end(input);
  });
}
