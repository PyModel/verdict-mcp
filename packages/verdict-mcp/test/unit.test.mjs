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

