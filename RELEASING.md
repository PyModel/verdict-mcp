# Releasing

Verdict-mcp publishes two packages from one workspace:

| Package | Current version |
| --- | --- |
| `@pymodel/verdict-mcp-agent-tools` | 0.1.0 |
| `@pymodel/verdict-mcp` | 0.15.0 |

The unscoped npm name `verdict-mcp` belongs to an unrelated project, so everything is
published under the `@pymodel` scope.

## Prerequisites

- An npm account with publish access to the **`@pymodel`** organization.
- `npm login`, then verify: `npm org ls pymodel`.
- Two-factor authentication enabled on the publishing account.
- A clean working tree and a green CI run on `main`.

Publishing is the only step here that changes a public registry. It needs an explicit go
from a maintainer.

## Versioning

The packages version independently:

- Breaking tool-surface changes to the server: major (or minor while `0.x`).
- New tools or options: minor.
- Fixes: patch.
- `agent-tools` follows its own semver.

