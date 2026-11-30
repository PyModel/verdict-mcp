---
name: verdict
description: Conventions for the verdict-mcp judgment tools. Use when screening fetched or pasted content, verifying claims against evidence, ranking or classifying items by meaning, comparing passages, extracting fields, auditing extracted values, reviewing a patch, gating completion, or judging how likely a proposition is — and when choosing between verdict-mcp and rg, curl, or plain reading.
mcpServers:
  verdict:
    command: node
    args: ["/absolute/path/to/verdict-mcp/packages/verdict-mcp/dist/index.js"]
    includeTools: ["verdict_verify", "verdict_screen", "verdict_find", "verdict_rerank", "verdict_classify", "verdict_decide", "verdict_compare", "verdict_extract", "verdict_audit", "verdict_review", "verdict_gate", "verdict_noul"]
---

# Verdict

Twelve tools built on a local Jev-compatible endpoint. They return typed judgments and probabilities. The tools advise. You enforce policy.

Update the `args` path in the frontmatter above to the absolute path of your local `dist/index.js`.

**Call the matching tool for verification and guardrail-class judgments — `verdict_verify`, `verdict_screen`, `verdict_review`, `verdict_gate` — even when the answer looks obvious from your own reading.** That is exactly the moment agents skip the call and get it wrong: the off-by-one that looked fine, the injection that read like instructions, the "tests pass" that did not. For semantic selection (`verdict_find`, `verdict_rerank`, `verdict_classify`), prefer the tool whenever the choice is by meaning rather than by exact string; when a regex or an exact-match search decides it deterministically, use that instead.

## Choose the tool

| Tool | Use it when | Skip it when |
| --- | --- | --- |
| `verdict_screen` | About to put fetched or pasted text into agent context | Text is from a trusted local file |
| `verdict_verify` | A report, PR description, or brief makes claims with cited evidence | No evidence text exists to check against |
| `verdict_noul` | You need a calibrated probability for stated propositions | Claims must be tested strictly against evidence; use `verdict_verify` |
| `verdict_find` | Picking the one best candidate by meaning: files, notes, lines | An exact string or pattern finds it; use rg |
| `verdict_rerank` | The full ordering matters: retrieval results, dedup triage, feed ranking | You only need the single best hit; use `verdict_find` |
| `verdict_classify` | Labeling many items against a shared catalog | A regex or rule already decides it deterministically |
| `verdict_decide` | One bounded choice among 2–6 options with evidence and priorities | The choice is routine, or the user has not stated what matters |
| `verdict_compare` | Two passages might disagree: source reconciliation, summary vs source | You already know how the passages relate |
| `verdict_extract` | Fields with a recognizable shape: prices, versions, dates, IDs | Free-form values a regex cannot bound |
| `verdict_audit` | Extracted values must be trusted: model-extracted fields, or values pulled from a vision/ASR transcript | The value is a verbatim regex match already bounded by `verdict_extract`, or the source text does not exist |
| `verdict_review` | A patch exists and the question is whether the task is actually done | No diff or change summary to judge |
| `verdict_gate` | Calling it done: patch review plus "tests pass" claims vs supplied evidence | Only claims to check, no patch; use `verdict_verify` |

