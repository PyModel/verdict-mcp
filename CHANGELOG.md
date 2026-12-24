# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.9.0](https://github.com/PyModel/verdict-mcp/compare/v0.8.0...v0.9.0) (2026-12-24)


### Bug Fixes

* **release:** use separate release PRs so root-only releases tag and publish ([#30](https://github.com/PyModel/verdict-mcp/issues/30)) ([e8b5f17](https://github.com/PyModel/verdict-mcp/commit/e8b5f1793b26d31ce356e05a257d1fc52f4d6984))
* **screen:** skip unsupported Clef 2 shadow requests ([#35](https://github.com/PyModel/verdict-mcp/issues/35)) ([529be44](https://github.com/PyModel/verdict-mcp/commit/529be44a5343843ddefe4422c1f16fa4ae161039))
* **server:** ask for a verdict only when it settles something ([#41](https://github.com/PyModel/verdict-mcp/issues/41)) ([8f06927](https://github.com/PyModel/verdict-mcp/commit/8f06927e0f94ca9b7b49b196c17daa743f3116bb))

## [0.8.0](https://github.com/PyModel/verdict-mcp/compare/v0.7.0...v0.8.0) (2026-12-03)


### Features

* **cli:** add 24h background update notice, --upgrade, and [@latest](https://github.com/latest) npx docs ([#28](https://github.com/PyModel/verdict-mcp/issues/28)) ([42a04d5](https://github.com/PyModel/verdict-mcp/commit/42a04d54a670b9c07647894818115b5e6daf76ef))

## [0.7.0](https://github.com/PyModel/verdict-mcp/compare/v0.6.0...v0.7.0) (2026-12-03)


### Features

* **server:** embed Verdict app setup instructions and action errors ([#24](https://github.com/PyModel/verdict-mcp/issues/24)) ([e576d30](https://github.com/PyModel/verdict-mcp/commit/e576d30a74dc973cb4260ed3549105168c962650))


### Performance Improvements

* Round-3 hardening, &lt;2k LOC trim, 2.2x faster test suite, and property coverage ([#27](https://github.com/PyModel/verdict-mcp/issues/27)) ([502fbb0](https://github.com/PyModel/verdict-mcp/commit/502fbb00fbc4fc9beee169dd7b240d700db2d706))
* **server:** emit Verdict setup guidance only on failure ([#26](https://github.com/PyModel/verdict-mcp/issues/26)) ([cc771b6](https://github.com/PyModel/verdict-mcp/commit/cc771b6e016d93bb190341b10c75c2aaed5a15ae))

## [0.6.0](https://github.com/PyModel/verdict-mcp/compare/v0.5.0...v0.6.0) (2026-12-03)


### Performance Improvements

* optimize MCP latency, harden validators, and add invariant properties ([#22](https://github.com/PyModel/verdict-mcp/issues/22)) ([81f2b15](https://github.com/PyModel/verdict-mcp/commit/81f2b157998fd2c78753b7bb3aefc2cc1c47c188))

## [0.5.0](https://github.com/PyModel/verdict-mcp/compare/v0.4.0...v0.5.0) (2026-12-02)


### Features

* add an experimental, opt-in score log for verdict_screen ([#19](https://github.com/PyModel/verdict-mcp/issues/19)) ([212bde9](https://github.com/PyModel/verdict-mcp/commit/212bde946092237c623f5e632d124d2827622ac3))
* log an experimental shadow side score for verdict_screen ([#20](https://github.com/PyModel/verdict-mcp/issues/20)) ([c1393f4](https://github.com/PyModel/verdict-mcp/commit/c1393f45c38f5e1d2e9c17d3a4171ad0cf90c7f2))
* opt in to Verdict's isolated decision mode ([#16](https://github.com/PyModel/verdict-mcp/issues/16)) ([5ccea34](https://github.com/PyModel/verdict-mcp/commit/5ccea342d028b66f7d0ab1b264200336c77961a4))


### Bug Fixes

* validate questions before sending a request ([#18](https://github.com/PyModel/verdict-mcp/issues/18)) ([f37c4a1](https://github.com/PyModel/verdict-mcp/commit/f37c4a13ca833d658dc4bd2cdc68328450916aa3))

## [0.4.0](https://github.com/PyModel/verdict-mcp/compare/v0.3.0...v0.4.0) (2026-12-01)


### Features

* name the calling agent in X-Verdict-Client ([#12](https://github.com/PyModel/verdict-mcp/issues/12)) ([1aae09b](https://github.com/PyModel/verdict-mcp/commit/1aae09b09f0c66eecd00433f4e0d49f83834fb3d))

## [0.3.0](https://github.com/PyModel/verdict-mcp/compare/v0.2.0...v0.3.0) (2026-12-01)


### Features

* let tools judge images from local files or data URLs ([d75d2fb](https://github.com/PyModel/verdict-mcp/commit/d75d2fb9a2e63ef7a7607fa3f34f77a54970f651))
* **server:** send tool-use instructions and restyle the skill ([84bce25](https://github.com/PyModel/verdict-mcp/commit/84bce2588cc3f2e1c2db45fd6197b22632397b0f))
* share one answer check and accept each model's answer shape ([cd94f31](https://github.com/PyModel/verdict-mcp/commit/cd94f318ccec53b068c3ec628291bf5be968d810))


### Bug Fixes

* keep inferred scores in range and retry oversize error bodies ([cd94f31](https://github.com/PyModel/verdict-mcp/commit/cd94f318ccec53b068c3ec628291bf5be968d810))

## [0.2.0] - 2026-11-30

### Fixed

- The built CLI entry is executable, so local `npx` and installers that preserve
  tarball modes can run `verdict-mcp` without a permission error.

## [0.1.0] - 2026-11-30

First public release.

### Added

- `@pymodel/verdict-mcp` 0.1.0: an MCP server with twelve typed judgment tools —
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

### Fixed

- HTTP mode now rejects a taken port with a clear message instead of crashing, and bounds
  shutdown for active requests with a five-second force-close.
- The shipped agent skill runs the published package through `npx` instead of requiring a
  source checkout.

### Documentation

- Local setup with the native macOS Verdict app running PPLX 1.3 Flash on loopback.
- HTTP port override guidance, tag-rewrite migration notes, and a hero banner.

[0.2.0]: https://github.com/PyModel/verdict-mcp/releases/tag/v0.2.0
[0.1.0]: https://github.com/PyModel/verdict-mcp/releases/tag/v0.1.0
