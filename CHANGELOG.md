# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.15.0] - 2026-11-30

First public release.

### Added

- `@pymodel/verdict-mcp` 0.15.0: an MCP server with twelve typed judgment tools —
  `verdict_screen`, `verdict_verify`, `verdict_noul`, `verdict_find`, `verdict_rerank`,
  `verdict_classify`, `verdict_decide`, `verdict_compare`, `verdict_extract`,
  `verdict_audit`, `verdict_review`, and `verdict_gate`.
- `@pymodel/verdict-mcp-agent-tools` 0.1.0: transport selection, question builders, and
  fail-closed reply validation for Jev-compatible endpoints.
- Stdio and stateless Streamable HTTP transports, with loopback origin checks, bearer
  authentication, path-token support, and concurrency shedding.
- Offline test suites covering tool behavior, malformed model answers, retries, deadlines,
  HTTP auth, and hook-gate integration.
- Agent skill and per-tool reference under `packages/verdict-mcp/skills/verdict`.

[0.15.0]: https://github.com/PyModel/verdict-mcp/releases/tag/v0.15.0
