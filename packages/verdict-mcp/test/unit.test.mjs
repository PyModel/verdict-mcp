import assert from "node:assert/strict";
import { test } from "node:test";
import {
  claimAction,
  classificationDecision,
  contradictsRecommendation,
  DECIDE_ESCAPE_HATCHES,
  ensureUniqueIds,
  existsVerdict,
  isRecord,
  marginOf,
  MAX_CANDIDATES,
  MAX_CANDIDATES_DECIDE,
  MAX_CLAIM_CHARS,
  MAX_GATE_CLAIMS,
  MAX_REVIEW_DOC_CHARS,
  MAX_CLASSES,
  MAX_ITEM_CHARS,
  MAX_ITEMS,
  rankCandidates,
  runRegex,
  requireCompleteContext,
  resolvePolicyThresholds,
  reviewAction,
  reviewComposite,
  worstAction,
  normalizeEvidence,
  hasNonEmptyEvidence,
  sanitizeId,
  screenRecommendation,
  truncate,
  verifyAction,
} from "../dist/lib.js";

test("sanitizeId keeps safe characters and drops the rest", () => {
  assert.equal(sanitizeId("src/lib.ts"), "src_lib.ts");
  assert.equal(sanitizeId("note: hello?!"), "note_hello");
  assert.equal(sanitizeId("???"), "");
  assert.equal(sanitizeId("a".repeat(100)).length, 64);
});


test("isRecord accepts plain objects and rejects null, arrays, and primitives", () => {
  assert.equal(isRecord({}), true);
  assert.equal(isRecord({ answers: {} }), true);
  assert.equal(isRecord(Object.create(null)), true);
  assert.equal(isRecord([]), false);
  assert.equal(isRecord(null), false);
  assert.equal(isRecord(undefined), false);
  assert.equal(isRecord("answers"), false);
  assert.equal(isRecord(0), false);
  assert.equal(isRecord(() => {}), false);
});
test("ensureUniqueIds assigns fallbacks and resolves collisions", () => {
  const { items, renamed } = ensureUniqueIds(
    [
      { id: "src/lib.ts", text: "a" },
      { id: "src/lib.ts", text: "b" },
      { text: "c" },
    ],
    "candidate",
  );
  assert.deepEqual(
    items.map((i) => i.id),
    ["src_lib.ts", "src_lib.ts_1", "candidate2"],
  );
  assert.equal(renamed.size, 1);
});

test("truncate marks truncated text", () => {
  const out = truncate("abcdef", 3);
  assert.equal(out.length > 3, true);
  assert.match(out, /…truncated\]$/);
  assert.equal(truncate("abc", 3), "abc");
});

test("verifyAction gates on auto-accept threshold", () => {
  assert.equal(verifyAction(0.8, 0.8), "auto");
  assert.equal(verifyAction(0.79, 0.8), "review");
  assert.equal(verifyAction(0.99, 0.8), "auto");
});

test("screenRecommendation escalates by injection then demotes junk", () => {
  assert.deepEqual(screenRecommendation({ injection: 0.9, blockAt: 0.75, reviewAt: 0.25 }).action, "block");
  assert.deepEqual(screenRecommendation({ injection: 0.4, blockAt: 0.75, reviewAt: 0.25 }).action, "review");
  assert.deepEqual(screenRecommendation({ injection: 0.01, blockAt: 0.75, reviewAt: 0.25 }).action, "pass");
  assert.deepEqual(
    screenRecommendation({ injection: 0.01, substance: 0.1, blockAt: 0.75, reviewAt: 0.25 }).action,
    "skip",
  );
  assert.deepEqual(
    screenRecommendation({ injection: 0.01, relevance: 0.05, blockAt: 0.75, reviewAt: 0.25 }).action,
    "skip",
  );
});

test("existsVerdict uses cookbook thresholds", () => {
  assert.equal(existsVerdict(0.98), "answered");
  assert.equal(existsVerdict(0.46), "partial");
  assert.equal(existsVerdict(0.14), "absent");
});

