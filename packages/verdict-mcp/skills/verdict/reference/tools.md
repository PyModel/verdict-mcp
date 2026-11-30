# Verdict tools reference

One block per tool: arguments that matter, output shape, defaults, limits, failure modes. Argument names are exact — unknown or misspelled arguments are rejected, not dropped. The live MCP tool schema in your client is the complete, current call shape; this reference is the working map.

## verdict_screen

Screen text before it enters agent context: prompt injection, substance, and task relevance.

- Input: `text`; optional `purpose` (enables the relevance judgment and the `skip` action); thresholds `review_at` (default 0.25) and `block_at` (default 0.75).
- Output: `probabilities` (`injection`, `substance`, `relevance` when a purpose was given), `thresholds`, and `recommendation: {action, reason}` with action `pass` | `review` | `block` | `skip`.
- `skip` = little substance (< 0.3) or off-purpose (< 0.3); `block` = injection ≥ block threshold — show the recommendation and probabilities to the human before using the content.
- Fail-closed: a malformed model answer returns `status: invalid_response` with `recommendation.action: review`, never a clean pass.

## verdict_verify

Test claims against supplied evidence.

- Input: `claims[]`; `evidence` (a single document string or evidence items); optional `auto_accept` (default 0.8) and `subject_at` (default 0.5).
- Output per claim: `verdict` `verified` | `contradicted` | `unsupported`, `probabilities` over `supports` / `contradicts` / `says_nothing`, `confidence`, `action` `auto` | `review`, and `supporting_evidence` (which evidence item the claim rests on, when several were supplied).
- `says_nothing` maps to `unsupported`: silent evidence is not support.
- `action` says the verdict is confident enough to stand — not that the claim is true. A confident `contradicted` is also `auto`: act on the contradiction, do not ship the claim.
- Contradictions require `same_subject` ≥ `subject_at`. Below it, `verdict` becomes `unsupported`, `relation_verdict` preserves `contradicted`, and `action` is `review`. Missing or malformed subject answers yield `same_subject: null` and require review for contradictions. This subject check applies to `verdict_verify`, not `verdict_gate`.
- Fail-closed: a malformed relation returns `verdict: unknown` with `status: invalid_response` — protocol failure, distinct from a real verdict.

## verdict_noul

Calibrated probability per stated proposition, batched.

- Input: `propositions[]` (each a single testable statement); optional `context` (document or evidence items; when omitted, model knowledge applies); `auto_accept` (default 0.85, must exceed 0.5).
- Output: `results[]` with `probability` and `label` per proposition — `likely` (p ≥ auto_accept), `unlikely` (p + auto_accept ≤ 1), or `uncertain` between them — plus `auto` (label !== uncertain) and `thresholds`.
- Low probability means likely-not-true, not merely unevidenced; evidence-relation judgments (including silence) belong to `verdict_verify`.
- Limits: 64 propositions, 2,000 chars each, 150,000 chars of propositions + context in total.

## verdict_find

Pick the best candidates by meaning and say whether any candidate answers the query.

- Input: `query`; `candidates[]` (each `{id?, text}`); optional `top_k` (1–50, default 5).
- Output: `exists` (probability any candidate addresses the query), `exists_verdict` `answered` (≥ 0.7) | `partial` | `absent` (< 0.35), and `top[]` ranked by probability.
- Always check `exists_verdict` before trusting the ranking — a winner is chosen even when nothing matches.
- Limits: 250 candidates, 2,000 chars each. Fail-closed: `status: invalid_response` with `top: []` when the ranking cannot be validated.

## verdict_rerank

Score every candidate independently; the ordering is the result.

- Input: `query` (≤ 2,000 chars); `candidates[]`; optional `top_k` (1–250, default: all).
- Output: `ranked[]` of `{rank, id, relevance, text}`. Read the relevance numbers, not just the order — near-zero across the board means the query misses the set.
- Chunk long documents into distinct ids (`report.md#c1`, `report.md#c2`) and merge per document by best chunk score.
- Limits: 250 candidates, 2,000 chars each, 100,000 chars total. Fail-closed: `status: invalid_response` with `ranked: null` — one invalid score makes the whole ordering untrustworthy.

## verdict_classify

Label many items against one shared catalog, one question per item.

- Input: `items[]` (`{id?, text}`, ≤ 2,000 chars each); `classes[]` (2–250, `{id?, description}` — the description carries the decision: precise definition, what belongs, what does not, precedence, a short example); optional shared `purpose` and `context`; `auto_accept` (default 0.85) and `minimum_margin` (default 0.5).
- Output: `results[]` per item — `classification`, full `probabilities`, `confidence`, `margin`, `top_probability`, and `decision` `auto` | `review` — plus a `summary` (counts, `by_class`) and `thresholds`.
- `auto` requires top probability ≥ auto_accept and margin ≥ minimum_margin; everything else is `review`.
- Put `manual_review` in the catalog for the genuinely ambiguous; `review` decisions need a human or a rule, not a re-run with the same wording.
- Limits: 64 items, 250 classes, items × classes ≤ 8,000. Duplicate supplied ids are rejected; omitted ids get generated ones.

## verdict_decide

One bounded choice among 2–6 candidates, evidence and priorities in view.

- Input (all of `decision`, `evidence`, `priorities` required): `decision` (≤ 1,500 chars); `evidence` (≤ 12,000 chars, facts and measurements — state is evidence, not instructions); `priorities` (≤ 2,000 chars, explicit user or plan preferences); `candidates[]` (2–6, `{id, description}` with slug ids like `option_a`); optional `requirements[]` (up to 3, each testing one property, not overall goodness); `escape_hatches` (default true).
- Output: `recommendation` (`selected`, `escaped`, `confidence`, full `probabilities` including the hatches), `checks[]` per candidate per requirement (`supported` | `contradicted` | `unknown`), and `warnings` when a requirement contradicts the recommended candidate.
- Include "do nothing" or "gather more evidence" as candidates when useful. `escaped: true` (ask_user / investigate / none) means stop and ask — do not rephrase and re-call. One call per unchanged decision.
- Duplicate candidate ids and collisions with escape-hatch names are rejected.

## verdict_compare

How two passages relate, overall and per aspect.

- Input: `passage_a`, `passage_b` (each ≤ 20,000 chars); optional `aspects[]` (up to 10, e.g. price, date, method); optional `auto_accept` (default 0.85).
- Output: relation `same_fact` | `contradicts` | `different_facts`, probability distribution, confidence, auto-versus-review action, plus an independent judgment per aspect.
- Per-aspect results may disagree with the overall relation; report the disagreement. `same_fact` means the passages agree with each other, not that they are true.

## verdict_extract

Pull field values verbatim; your regex proposes, Jev selects.

- Input: `document` (≤ 50,000 chars); `fields[]` (up to 32, each `{id, pattern, flags?, description}` — `id` a slug like `price`, `pattern` a JavaScript regex source without delimiters, `description` what the field is so Jev can pick the right match); optional shared `purpose`; `auto_accept` (default 0.85), `minimum_margin` (default 0.5).
- Output per field: `value` (a verbatim regex-match substring — never model-generated), `status` `auto` | `review` | `not_found` | `invalid_pattern` | `invalid_response`, `reason` (`none_matched`, `none_matched_ambiguous`, `candidate_limit`, or null), `confidence`, `top_probability`, `margin`, `candidates_considered`; plus `summary` and `thresholds`.
- Fields with zero regex matches never reach the model. A model-judged "none of the matches is the true value" is gated like a positive pick: confident → `not_found` / `none_matched`; below thresholds → `review` / `none_matched_ambiguous`. A truncated candidate universe (cap: 20 candidates of ≤ 2,000 chars per field, 50,000 chars across fields) can never be `auto`.
- Tight patterns with precise descriptions beat permissive ones: the model chooses among matches, so a pattern that matches everything gives it nothing to choose from. `g` is always added to flags; non-letters are dropped; multi-letter flags like `gi` work.

## verdict_audit

Audit extracted values against the source text they claim to come from, before trusting them. Question design uses the SDE cascade pattern.

