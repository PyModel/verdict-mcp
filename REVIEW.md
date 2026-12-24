# Review guide

Verdict MCP gives agents judgments that they act on. The worst failure is a wrong answer that looks like a verdict.

## Report these first

- A malformed, missing, truncated or timed-out model answer that becomes a pass, a no-match, an empty ranking or `auto`. It must be `invalid_response`, `review` or an error.
- An input without a cap or a budget, or an unknown argument that is accepted.
- Untrusted text placed in question instructions or criteria instead of `state`.
- A secret, token or screened text in a log, an error or a result.
- An HTTP bind, path token or image path that lets a remote caller in or reads a file for one.
- A tool name, argument, output field, default or limit that changes without the matching skill, reference and README text.
- Instructions that push agents to call a tool as a ritual, or that drop a safety rule.

## Evidence

Give a file and line for each claim, the input that triggers it and the result it causes. If you did not confirm it, say so or leave it out.

## Skip

- `package-lock.json`, `dist/`, `CHANGELOG.md`, `.release-please-manifest.json`, version bumps and `assets/`.
- Whatever `scripts/check.sh` and ci check: types, tests, comments, package contents, workspace versions and the title.
- Refactors and dependencies that the pull request does not need.

Leave at most five minor or style comments per review.
