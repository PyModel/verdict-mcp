import { spawn } from "node:child_process";
import { access, mkdir, readFile, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const PACKAGE_NAME = "@pymodel/verdict-mcp";
export const DEFAULT_REGISTRY_URL = `https://registry.npmjs.org/${PACKAGE_NAME}/latest`;
export const UPDATE_CHECK_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_REGISTRY_BYTES = 65_536;
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const FALSY_RE = /^(0|false|no|off)$/i;
const TRUTHY_RE = /^(1|true|yes|on)$/i;

interface ParsedSemver { major: number; minor: number; patch: number; pre: string[] }

export function parseSemver(raw: unknown): ParsedSemver | null {
  if (typeof raw !== "string") return null;
  const m = SEMVER_RE.exec(raw.trim());
  if (!m) return null;
  const major = Number(m[1]), minor = Number(m[2]), patch = Number(m[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return null;
  const pre = m[4] ? m[4].split(".") : [];
  if (pre.some((id) => !id.length)) return null;
  return { major, minor, patch, pre };
}

export function isNewerVersion(candidate: unknown, current: unknown): boolean {
  const a = parseSemver(candidate), b = parseSemver(current);
  if (!a || !b) return false;
  if (a.major !== b.major) return a.major > b.major;
  if (a.minor !== b.minor) return a.minor > b.minor;
  if (a.patch !== b.patch) return a.patch > b.patch;
  if (!a.pre.length && !b.pre.length) return false;
  if (!a.pre.length) return true;
  if (!b.pre.length) return false;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i], y = b.pre[i];
    if (x === undefined) return false;
    if (y === undefined) return true;
    if (x === y) continue;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) > Number(y);
    if (xn !== yn) return !xn;
    return x > y;
  }
  return false;
}

export function shouldCheckForUpdates(env: NodeJS.ProcessEnv = process.env): boolean {
  if (TRUTHY_RE.test(env.VERDICT_MCP_NO_UPDATE_CHECK?.trim() ?? "")) return false;
  if (FALSY_RE.test(env.VERDICT_MCP_UPDATE_CHECK?.trim() ?? "")) return false;
  if (env.NODE_ENV?.trim() === "test") return false;
  const ci = env.CI?.trim();
  if (ci && !FALSY_RE.test(ci)) return false;
  return true;
}

export function updateCachePath(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.VERDICT_MCP_UPDATE_CACHE?.trim();
  if (override) return override;
  const base = env.XDG_CACHE_HOME?.trim() || join(homedir(), ".cache");
  return join(base, "verdict-mcp", "update-check.json");
}

function registryUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.VERDICT_MCP_UPDATE_REGISTRY_URL?.trim() || DEFAULT_REGISTRY_URL;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch { return null; }
}

export async function fetchLatestVersion(url: string, signal?: AbortSignal, timeoutMs = 2_000): Promise<string | null> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;
  try { response = await fetch(url, { headers: { Accept: "application/json" }, signal: combined }); } catch { return null; }
  if (!response.ok) { void response.body?.cancel().catch(() => {}); return null; }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REGISTRY_BYTES) { void reader.cancel().catch(() => {}); return null; }
      chunks.push(value);
    }
  } catch { void reader.cancel().catch(() => {}); return null; } finally { try { reader.releaseLock(); } catch {} }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks, total).toString("utf8")) as unknown;
    const version = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).version : undefined;
    return typeof version === "string" && parseSemver(version) ? version.trim() : null;
  } catch { return null; }
}

async function readCache(path: string): Promise<{ checkedAt: number; latest: string } | null> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if (typeof rec.checkedAt !== "number" || !Number.isFinite(rec.checkedAt) || typeof rec.latest !== "string" || !parseSemver(rec.latest)) return null;
    return { checkedAt: rec.checkedAt, latest: rec.latest };
  } catch { return null; }
}

async function writeCache(path: string, checkedAt: number, latest: string): Promise<void> {
  const tmp = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(tmp, JSON.stringify({ checkedAt, latest }), "utf8");
    await rename(tmp, path);
  } catch { await unlink(tmp).catch(() => {}); }
}

export const formatUpdateNotice = (current: string, latest: string): string =>
  `[verdict-mcp] update available: ${current} -> ${latest} — run: verdict-mcp --upgrade (or npm install -g ${PACKAGE_NAME}@latest)\n`;

export interface UpdateCheckOptions {
  env?: NodeJS.ProcessEnv; delayMs?: number; ttlMs?: number; timeoutMs?: number; now?: () => number; write?: (line: string) => void;
}

export function scheduleUpdateCheck(currentVersion: string, opts: UpdateCheckOptions = {}): () => void {
  const env = opts.env ?? process.env;
  if (!shouldCheckForUpdates(env)) return () => {};
  const url = registryUrl(env);
  if (!url) return () => {};
  const cachePath = updateCachePath(env), delayMs = opts.delayMs ?? 1_500, ttlMs = opts.ttlMs ?? UPDATE_CHECK_TTL_MS;
  const timeoutMs = opts.timeoutMs ?? 2_000, now = opts.now ?? (() => Date.now()), write = opts.write ?? ((s) => { process.stderr.write(s); });
  const controller = new AbortController();
  const run = async () => {
    if (controller.signal.aborted) return;
    const cached = await readCache(cachePath);
    const ts = now();
    if (cached && ts >= cached.checkedAt - 60_000 && ts - cached.checkedAt < ttlMs) {
      if (isNewerVersion(cached.latest, currentVersion)) write(formatUpdateNotice(currentVersion, cached.latest));
      return;
    }
    const latest = await fetchLatestVersion(url, controller.signal, timeoutMs);
    if (!latest || controller.signal.aborted) return;
    await writeCache(cachePath, now(), latest);
    if (!controller.signal.aborted && isNewerVersion(latest, currentVersion)) write(formatUpdateNotice(currentVersion, latest));
  };
  const timer = setTimeout(() => { void run().catch(() => {}); }, delayMs);
  timer.unref?.();
  return () => { clearTimeout(timer); controller.abort(); };
}

export async function localCheckoutRoot(entryPath: string): Promise<string | null> {
  let real: string;
  try { real = await realpath(entryPath); } catch { return null; }
  if (real.includes(`${sep}node_modules${sep}`)) return null;
  let dir = dirname(real);
  for (let i = 0; i < 4; i++) {
    try { await access(join(dir, ".git")); return dir; } catch {}
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export interface UpgradeOptions {
  checkOnly?: boolean; entryPath?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number; write?: (line: string) => void; install?: () => Promise<number>;
}

export async function runUpgrade(currentVersion: string, opts: UpgradeOptions = {}): Promise<number> {
  const env = opts.env ?? process.env, write = opts.write ?? ((s) => { process.stdout.write(s); });
  const url = registryUrl(env);
  if (!url) { write(`verdict-mcp: invalid update registry URL.\n`); return 1; }
  const latest = await fetchLatestVersion(url, undefined, opts.timeoutMs ?? 10_000);
  if (!latest) { write(`verdict-mcp: could not check npm registry for updates. Check your network or run: npm install -g ${PACKAGE_NAME}@latest\n`); return 1; }
  await writeCache(updateCachePath(env), Date.now(), latest);
  if (!isNewerVersion(latest, currentVersion)) { write(`verdict-mcp ${currentVersion} is already up to date (latest: ${latest}).\n`); return 0; }
  if (opts.checkOnly) { write(`verdict-mcp update available: ${currentVersion} -> ${latest}. Run: verdict-mcp --upgrade\n`); return 0; }
  const checkout = await localCheckoutRoot(opts.entryPath ?? fileURLToPath(new URL("./index.js", import.meta.url)));
  if (checkout) { write(`verdict-mcp ${currentVersion} -> ${latest} is running from a local checkout (${checkout}). Run git pull && npm run build there, or update the global CLI with: npm install -g ${PACKAGE_NAME}@latest\n`); return 0; }
  const install = opts.install ?? (() => new Promise<number>((resolve) => {
    const cmd = process.platform === "win32" ? "npm.cmd" : "npm";
    const child = spawn(cmd, ["install", "-g", `${PACKAGE_NAME}@latest`], { stdio: "inherit", env });
    child.on("error", () => resolve(1));
    child.on("close", (code) => resolve(code ?? 1));
  }));
  write(`Upgrading ${PACKAGE_NAME}: ${currentVersion} -> ${latest}...\n`);
  const code = await install();
  if (code === 0) write(`verdict-mcp upgraded to ${latest}. Restart your MCP client to load the new version.\n`);
  else write(`verdict-mcp upgrade failed (exit ${code}). Run manually: npm install -g ${PACKAGE_NAME}@latest\n`);
  return code;
}
