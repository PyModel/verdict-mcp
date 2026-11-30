import { Worker } from "node:worker_threads";

/** Max candidates in one verdict_find call. Jev Choice supports up to 255 options. */
export const MAX_CANDIDATES = 250;

/** Default per-candidate text cap (characters) to keep request size bounded. */
export const MAX_CANDIDATE_CHARS = 2000;

// Float-safe tolerance for probability-sum checks: a mathematically exact
// 0.01 delta (e.g. a 0.99 sum) can compare greater than 0.01 in IEEE-754.
export const PROBABILITY_SUM_TOLERANCE = 0.01 + 1e-12;

/**
 * A JSON object on the wire: present, non-null, and not an array. Shared by the
 * transport boundary (provider payloads) and the tool boundary (the `answers`
 * envelope), so both agree on what counts as a record.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Sanitize a caller-supplied id into a safe Choice option key.
 * Keeps alphanumerics, underscore, dash and dot; collapses the rest.
 */
export function sanitizeId(id: string): string {
  const cleaned = id.replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 64) : "";
}

