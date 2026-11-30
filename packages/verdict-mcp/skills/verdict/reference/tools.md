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

