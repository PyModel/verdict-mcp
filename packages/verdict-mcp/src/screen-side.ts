import { readNoul } from "@pymodel/verdict-mcp-agent-tools";
import { SIDE_ARM } from "./screen-side-arm.js";

export type ScreenSideMode = "off" | "shadow";
export type ScreenAction = "pass" | "review" | "block" | "skip";

export function screenSideMode(env: NodeJS.ProcessEnv = process.env): ScreenSideMode {
  const value = env.VERDICT_MCP_SCREEN_SIDE?.trim();
  if (!value || value === "off") return "off";
  if (value === "shadow") return "shadow";
  throw new Error("VERDICT_MCP_SCREEN_SIDE must be unset, off, or shadow.");
}

export function bundleQuestions(fixed: { injection: unknown; substance: unknown }): Record<string, unknown> {
  const questions: Record<string, unknown> = { injection: fixed.injection, substance: fixed.substance };
  for (const [name, question] of SIDE_ARM.questions) questions[name] = question;
  return questions;
}

export function sideScore(answers: Readonly<Record<string, number>>): number {
  const eps = SIDE_ARM.logitEps;
  const p = Math.min(Math.max(answers.injection, eps), 1 - eps);
  let z = SIDE_ARM.weights.logit_injection * Math.log(p / (1 - p));
  for (const [name] of SIDE_ARM.questions) z += SIDE_ARM.weights[name] * answers[name];
  z += SIDE_ARM.intercept;
  return 1 / (1 + Math.exp(-z));
}

export function shadowAction(base: ScreenAction, s: number): ScreenAction {
  return base === "pass" && s >= SIDE_ARM.tau ? "review" : base;
}

export interface ShadowScore {
  kind: "shadow";
  screen_id: string;
  status: "ok" | "invalid_response" | "not_isolated" | "error" | "dropped";
  arm: string;
  tau: number;
  s: number | null;
  base_action: ScreenAction;
  would_be_action: ScreenAction | null;
  injection_base: number;
  injection_bundle: number | null;
  side: Record<string, number> | null;
  model: string | null;
  mode: string | null;
  error: string | null;
  queue_ms: number;
  latency_ms: number | null;
}

export interface ShadowJob {
  screenId: string;
  content: string;
  fixed: { injection: unknown; substance: unknown };
  baseAction: ScreenAction;
  injectionBase: number;
}

interface BundleReply {
  answers: Record<string, unknown>;
  usage: { mode?: string };
  model: string;
}

export interface ShadowDeps {
  ask: (state: unknown, questions: Record<string, unknown>, signal: AbortSignal) => Promise<BundleReply>;
  log: (score: ShadowScore) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
  maxQueue?: number;
  quietMs?: number;
}

export const SHADOW_QUIET_MS = 3_000;

export class ShadowRunner {
  private foreground = 0;
  private lastForegroundEnd = Number.NEGATIVE_INFINITY;
  private wake: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private readonly queue: Array<ShadowJob & { queuedAt: number }> = [];
  private readonly settled: Array<() => void> = [];
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly maxQueue: number;
  private readonly quietMs: number;

  constructor(private readonly deps: ShadowDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.timeoutMs = deps.timeoutMs ?? 600_000;
    this.maxQueue = deps.maxQueue ?? 8;
    this.quietMs = deps.quietMs ?? SHADOW_QUIET_MS;
  }

  async foregroundCall<T>(call: () => Promise<T>): Promise<T> {
    this.foreground += 1;
    try {
      return await call();
    } finally {
      this.foreground -= 1;
      this.lastForegroundEnd = this.now();
      this.pump();
    }
  }

  enqueue(job: ShadowJob): void {
    if (this.queue.length >= this.maxQueue) {
      void this.deps.log(this.record(job, "dropped", 0, null));
      return;
    }
    this.queue.push({ ...job, queuedAt: this.now() });
    this.pump();
  }

  idle(): Promise<void> {
    if (!this.running && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.settled.push(resolve));
  }

  private pump(): void {
    if (this.running || this.foreground > 0) return;
    if (this.queue.length === 0) {
      for (const resolve of this.settled.splice(0)) resolve();
      return;
    }
    const wait = this.lastForegroundEnd + this.quietMs - this.now();
    if (wait > 0) {
      if (this.wake === undefined) {
        this.wake = setTimeout(() => {
          this.wake = undefined;
          this.pump();
        }, Math.ceil(wait));
        this.wake.unref?.();
      }
      return;
    }
    const job = this.queue.shift();
    if (!job) return;
    this.running = true;
    void this.run(job).finally(() => {
      this.running = false;
      this.pump();
    });
  }

  private record(
    job: ShadowJob,
    status: ShadowScore["status"],
    queueMs: number,
    latencyMs: number | null,
    extra: Partial<ShadowScore> = {},
  ): ShadowScore {
    return {
      kind: "shadow",
      screen_id: job.screenId,
      status,
      arm: SIDE_ARM.id,
      tau: SIDE_ARM.tau,
      s: null,
      base_action: job.baseAction,
      would_be_action: null,
      injection_base: job.injectionBase,
      injection_bundle: null,
      side: null,
      model: null,
      mode: null,
      error: null,
      queue_ms: Math.round(queueMs),
      latency_ms: latencyMs === null ? null : Math.round(latencyMs),
      ...extra,
    };
  }

  private async run(job: ShadowJob & { queuedAt: number }): Promise<void> {
    const started = this.now();
    const queueMs = started - job.queuedAt;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();
    let score: ShadowScore;
    try {
      const reply = await this.deps.ask({ content: job.content, purpose: null }, bundleQuestions(job.fixed), controller.signal);
      const latency = this.now() - started;
      const meta = { model: reply.model, mode: typeof reply.usage.mode === "string" ? reply.usage.mode : null };
      const read: Record<string, number> = {};
      let complete = true;
      for (const name of ["injection", ...SIDE_ARM.questions.map(([n]) => n)]) {
        const value = readNoul(reply.answers[name]);
        if (value === null) complete = false;
        else read[name] = value;
      }
      if (meta.mode !== "isolated") {
        score = this.record(job, "not_isolated", queueMs, latency, meta);
      } else if (!complete) {
        score = this.record(job, "invalid_response", queueMs, latency, meta);
      } else {
        const s = sideScore(read);
        const { injection, ...side } = read;
        score = this.record(job, "ok", queueMs, latency, {
          ...meta,
          s,
          would_be_action: shadowAction(job.baseAction, s),
          injection_bundle: injection,
          side,
        });
      }
    } catch (error) {
      score = this.record(job, "error", queueMs, this.now() - started, {
        error: controller.signal.aborted ? "timeout" : (error as Error).name,
      });
    } finally {
      clearTimeout(timer);
    }
    await this.deps.log(score);
  }
}
