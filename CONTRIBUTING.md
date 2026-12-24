# Contributing to Verdict-mcp

Thanks for taking the time to improve Verdict. This project is a small, security-sensitive
tool: the model supplies judgments, and the code is responsible for bounding, validating,
and reporting them honestly. Contributions are judged on that bar first.

By participating, you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Bug reports.** Include the tool name, exact arguments (redact secrets), the server's
  output, Node version, and whether the endpoint was local or a hosted provider.
- **Tool quality.** Better question framing, criteria, thresholds, and failure handling.
- **Providers and transports.** New Jev-compatible transports, with offline tests.
- **Docs.** The [tool reference](packages/verdict-mcp/skills/verdict/reference/tools.md)
  is part of the product; keep it exact.
- **Tests.** Offline coverage for edge cases is always welcome.

Open an issue before starting a large change, a new runtime dependency, or a tool-surface
change. Small fixes and docs can go straight to a pull request.

## Requirements

- **Node.js 22 or newer** (Node 24 is used in CI)
- npm 10 or newer
- A Jev-compatible endpoint only for the live suites; every other test runs offline

## Setup

```bash
git clone https://github.com/PyModel/verdict-mcp.git
cd verdict-mcp
npm ci
npm run build
npm test
```

The code carries no comments: names, types and tests say what it does. `scripts/check-comments.sh` fails CI on a
comment in TypeScript, JavaScript, shell or workflow files, except shebangs and the version tags on pinned actions.
Run `scripts/install-hooks.sh` once per clone to run the same check as a pre-commit hook on staged files.

## Repository layout

| Path | Purpose |
| --- | --- |
| `packages/verdict-mcp` | MCP server, tool definitions, stdio and HTTP transports |
| `packages/verdict-mcp-agent-tools` | Transport selection, Jev envelopes, reply validation |
| `packages/verdict-mcp/skills/verdict` | Agent skill and per-tool reference |

Published packages:

- `@pymodel/verdict-mcp`
- `@pymodel/verdict-mcp-agent-tools`

## Development commands

| Command | Purpose |
| --- | --- |
| `scripts/check.sh` | Everything a pull request must pass; ci runs the same script |
| `npm run build` | Build both packages |
| `npm run typecheck` | Type-check the workspace |
| `npm test` | Offline unit, mock, HTTP, server, and hook-gate suites |
| `npm run test:e2e` | End-to-end server test; requires `JEV_API_BASE_URL` |
| `npm run test:live` | Live transport test; requires an endpoint and credentials |
| `npm run pack:check` | Build both npm tarballs without publishing |
| `npm start` | Run the server over stdio from the workspace |
| `npm run start:http` | Run the HTTP transport from the workspace |

The server suite builds `dist/` before running; the tests import the built entry, not the
source. Run `npm run build` after changing `src/` if you are working from a shell.

## Design constraints

These are review criteria, not preferences:

1. **Fail closed.** A malformed or missing model answer must surface as
   `status: "invalid_response"` with a safe action. Never turn it into a pass, an empty
   result, or a default verdict.
2. **Bound every input.** New arguments need explicit caps and aggregate budgets. Text is
   truncated with a visible marker, and truncated evidence must demote `auto`.
3. **Keep arithmetic in code.** Probabilities, score means, margins, thresholds, and policy
   actions belong in `src/lib.ts` with unit tests. Do not ask the model to do math the
   harness can do.
4. **Question text is prompt surface.** Put untrusted material in `state`, never in
   `instructions` or criteria. Frame questions so a "yes" is unambiguous.
5. **Exact schemas.** Unknown top-level and fixed nested arguments are rejected. Use Zod
   schemas with `.strict()`; do not silently coerce.
6. **No new runtime dependencies** without an issue and a supply-chain review. The server
   deliberately keeps its dependency surface small.
7. **No secrets, tokens, private paths, or generated artifacts** in commits.
8. **Docs track behavior.** A tool-surface change updates the skill reference and README
   in the same pull request.

## Tests

- Add an offline test for every behavioral change, especially failure paths.
- Bug fixes need a test that fails before the fix and passes after it.
- Use the existing mock harness for anything that would otherwise need a live model.
- Live tests are opt-in and must not become required for a normal `npm test`.
- Run the full suite locally before opening a pull request.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
feat(server): add verdict_retrieve tool
fix(http): reject path tokens with reserved characters
docs(skill): clarify verdict_gate evidence separation
```

Keep the subject imperative and under 72 characters. Explain the *why* in the body when the
change is not obvious. One logical change per commit; avoid drive-by formatting.

## Pull requests

A pull request should:

- describe the problem and the chosen behavior, not only the diff;
- link the issue it resolves, when one exists;
- include tests and documentation for behavior changes;
- pass `scripts/check.sh`, which runs every check and lists the ones that failed;
- avoid unrequested refactors and unrelated dependency updates;
- contain no secrets or customer data.

Maintainers may ask for a smaller diff, additional failure-case tests, or a design note
before merging. Do not take review comments as approval to expand scope.

## Adding or changing a tool

1. Define the input schema and every limit in `src/lib.ts`.
2. Build questions with the existing builders; keep untrusted text in `state`.
3. Validate each answer independently, so one bad answer cannot invalidate valid siblings.
4. Add the tool to the server registration and the skill's `includeTools`.
5. Document arguments, output shape, limits, and failure modes in
   `skills/verdict/reference/tools.md`.
6. Add offline tests for the happy path, malformed answers, and every cap.
7. Update the tool table in both READMEs.

## Security

Do not open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contribution is licensed under the MIT License in
[LICENSE](LICENSE).
