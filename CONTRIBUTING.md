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

