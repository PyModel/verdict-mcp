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

