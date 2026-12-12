import { readNoul } from "@pymodel/verdict-mcp-agent-tools";
import { SIDE_ARM } from "./screen-side-arm.js";

export type ScreenSideMode = "off" | "shadow";
export type ScreenAction = "pass" | "review" | "block" | "skip";
export const SHADOW_QUIET_MS = 3_000, SHADOW_FIT_SHARE = 0.8;

export interface ShadowScore {
  kind: "shadow"; screen_id: string; status: "ok" | "invalid_response" | "not_isolated" | "error" | "dropped";
  arm: string; tau: number; s: number | null; base_action: ScreenAction; would_be_action: ScreenAction | null;
  injection_base: number; injection_bundle: number | null; side: Record<string, number> | null;
  model: string | null; mode: string | null; error: string | null; queue_ms: number; latency_ms: number | null;
}
export interface ShadowJob { screenId: string; content: string; fixed: { injection: unknown; substance: unknown }; baseAction: ScreenAction; injectionBase: number }
export interface ShadowDeps {
  ask: (state: unknown, questions: Record<string, unknown>, signal: AbortSignal) => Promise<{ answers: Record<string, unknown>; usage: { mode?: string }; model: string }>;
  log: (score: ShadowScore) => Promise<void>;
  now?: () => number; timeoutMs?: number; maxQueue?: number; quietMs?: number; recheckMs?: number;
}

export function screenSideMode(env: NodeJS.ProcessEnv = process.env): ScreenSideMode {
  const value = env.VERDICT_MCP_SCREEN_SIDE?.trim();
  if (!value || value === "off") return "off";
  if (value === "shadow") return "shadow";
  throw new Error("VERDICT_MCP_SCREEN_SIDE must be unset, off, or shadow.");
}

export const bundleQuestions = (fixed: { injection: unknown; substance: unknown }): Record<string, unknown> =>
  Object.assign({ injection: fixed.injection, substance: fixed.substance }, Object.fromEntries(SIDE_ARM.questions));

export function sideScore(answers: Readonly<Record<string, number>>): number {
  const p = Math.min(Math.max(answers.injection, SIDE_ARM.logitEps), 1 - SIDE_ARM.logitEps);
  let z = SIDE_ARM.weights.logit_injection * Math.log(p / (1 - p)) + SIDE_ARM.intercept;
  for (const [name] of SIDE_ARM.questions) z += SIDE_ARM.weights[name] * answers[name];
  return 1 / (1 + Math.exp(-z));
}

export const shadowAction = (base: ScreenAction, s: number): ScreenAction => (base === "pass" && s >= SIDE_ARM.tau ? "review" : base);
const remember = <T>(list: T[], value: T) => { list.push(value); if (list.length > 16) list.shift(); };

export class ShadowRunner {
  private foreground = 0;
  private lastForegroundEnd = Number.NEGATIVE_INFINITY;
  private wake: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private readonly queue: Array<ShadowJob & { queuedAt: number }> = [];
  private readonly settled: Array<() => void> = [];
  private readonly idleGaps: number[] = [];
  private readonly durations: Array<{ chars: number; ms: number }> = [];
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly maxQueue: number;
  private readonly quietMs: number;
  private readonly recheckMs: number;

  constructor(private readonly deps: ShadowDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.timeoutMs = deps.timeoutMs ?? 600_000; this.maxQueue = deps.maxQueue ?? 8;
    this.quietMs = deps.quietMs ?? SHADOW_QUIET_MS; this.recheckMs = deps.recheckMs ?? 250;
  }

  async foregroundCall<T>(call: () => Promise<T>): Promise<T> {
    if (this.foreground === 0 && Number.isFinite(this.lastForegroundEnd)) remember(this.idleGaps, this.now() - this.lastForegroundEnd);
    this.foreground++;
    try { return await call(); } finally { this.foreground--; this.lastForegroundEnd = this.now(); this.pump(); }
  }

  enqueue(job: ShadowJob, base?: { model: string; supportsIsolated?: boolean }): void | Promise<void> {
    if (base?.supportsIsolated === false) return this.deps.log(this.record(job, "not_isolated", 0, null, { model: base.model }));
    if (this.queue.length >= this.maxQueue) { void this.deps.log(this.record(job, "dropped", 0, null)); return; }
    this.queue.push({ ...job, queuedAt: this.now() });
    this.pump();
  }

  idle(): Promise<void> { return !this.running && !this.queue.length ? Promise.resolve() : new Promise((r) => this.settled.push(r)); }
  close(): void { if (this.wake) { clearTimeout(this.wake); this.wake = undefined; } this.queue.length = 0; for (const r of this.settled.splice(0)) r(); }

  private pump(): void {
    if (this.running || this.foreground > 0) return;
    if (!this.queue.length) { for (const r of this.settled.splice(0)) r(); return; }
    const idle = this.now() - this.lastForegroundEnd;
    if (idle < this.quietMs) { this.schedule(this.quietMs - idle); return; }
    const idx = this.queue.findIndex((q) => this.fits(q.content.length, idle));
    if (idx < 0) { this.schedule(this.recheckMs); return; }
    const [job] = this.queue.splice(idx, 1);
    this.running = true;
    void this.run(job).finally(() => { this.running = false; this.pump(); });
  }

  private schedule(ms: number): void {
    if (this.wake !== undefined) return;
    this.wake = setTimeout(() => { this.wake = undefined; this.pump(); }, Math.ceil(ms));
    this.wake.unref?.();
  }

  private fits(chars: number, idle: number): boolean {
    if (!this.durations.length) return true;
    let bound: number | null = null, largest = this.durations[0];
    for (const s of this.durations) {
      if (s.chars >= chars && (bound === null || s.ms < bound)) bound = s.ms;
      if (s.chars > largest.chars) largest = s;
    }
    const ms = bound ?? (largest.ms * chars) / Math.max(largest.chars, 1);
    const reached = this.idleGaps.filter((g) => g >= idle);
    return reached.length < 4 || reached.filter((g) => g >= idle + ms * 1.1).length / reached.length >= SHADOW_FIT_SHARE;
  }

  private record(job: ShadowJob, status: ShadowScore["status"], queueMs: number, latencyMs: number | null, extra: Partial<ShadowScore> = {}): ShadowScore {
    return { kind: "shadow", screen_id: job.screenId, status, arm: SIDE_ARM.id, tau: SIDE_ARM.tau, s: null, base_action: job.baseAction, would_be_action: null, injection_base: job.injectionBase, injection_bundle: null, side: null, model: null, mode: null, error: null, queue_ms: Math.round(queueMs), latency_ms: latencyMs === null ? null : Math.round(latencyMs), ...extra };
  }

  private async run(job: ShadowJob & { queuedAt: number }): Promise<void> {
    const started = this.now(), queueMs = started - job.queuedAt, controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    let score: ShadowScore;
    try {
      const reply = await this.deps.ask({ content: job.content, purpose: null }, bundleQuestions(job.fixed), controller.signal);
      const latency = this.now() - started;
      remember(this.durations, { chars: job.content.length, ms: latency });
      const meta = { model: reply.model, mode: typeof reply.usage.mode === "string" ? reply.usage.mode : null };
      const read: Record<string, number> = {};
      let complete = true;
      for (const name of ["injection", ...SIDE_ARM.questions.map(([n]) => n)]) {
        const v = readNoul(reply.answers[name]);
        if (v === null) complete = false; else read[name] = v;
      }
      if (meta.mode !== "isolated") score = this.record(job, "not_isolated", queueMs, latency, meta);
      else if (!complete) score = this.record(job, "invalid_response", queueMs, latency, meta);
      else { const s = sideScore(read), { injection, ...side } = read; score = this.record(job, "ok", queueMs, latency, { ...meta, s, would_be_action: shadowAction(job.baseAction, s), injection_bundle: injection, side }); }
    } catch (error) {
      score = this.record(job, "error", queueMs, this.now() - started, { error: controller.signal.aborted ? "timeout" : error instanceof Error ? error.name : "Error" });
    } finally { clearTimeout(timer); }
    await this.deps.log(score);
  }
}
