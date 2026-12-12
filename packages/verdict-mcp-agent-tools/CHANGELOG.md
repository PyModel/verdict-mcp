# Changelog

## [0.4.3](https://github.com/PyModel/verdict-mcp/compare/agent-tools-v0.4.2...agent-tools-v0.4.3) (2026-12-12)


### Bug Fixes

* **screen:** skip unsupported Clef 2 shadow requests ([#35](https://github.com/PyModel/verdict-mcp/issues/35)) ([529be44](https://github.com/PyModel/verdict-mcp/commit/529be44a5343843ddefe4422c1f16fa4ae161039))

## [0.4.2](https://github.com/PyModel/verdict-mcp/compare/agent-tools-v0.4.1...agent-tools-v0.4.2) (2026-12-03)


### Performance Improvements

* Round-3 hardening, &lt;2k LOC trim, 2.2x faster test suite, and property coverage ([#27](https://github.com/PyModel/verdict-mcp/issues/27)) ([502fbb0](https://github.com/PyModel/verdict-mcp/commit/502fbb00fbc4fc9beee169dd7b240d700db2d706))

## [0.4.1](https://github.com/PyModel/verdict-mcp/compare/agent-tools-v0.4.0...agent-tools-v0.4.1) (2026-12-03)


### Performance Improvements

* optimize MCP latency, harden validators, and add invariant properties ([#22](https://github.com/PyModel/verdict-mcp/issues/22)) ([81f2b15](https://github.com/PyModel/verdict-mcp/commit/81f2b157998fd2c78753b7bb3aefc2cc1c47c188))

## [0.4.0](https://github.com/PyModel/verdict-mcp/compare/agent-tools-v0.3.0...agent-tools-v0.4.0) (2026-12-02)


### Features

* add an experimental, opt-in score log for verdict_screen ([#19](https://github.com/PyModel/verdict-mcp/issues/19)) ([212bde9](https://github.com/PyModel/verdict-mcp/commit/212bde946092237c623f5e632d124d2827622ac3))
* log an experimental shadow side score for verdict_screen ([#20](https://github.com/PyModel/verdict-mcp/issues/20)) ([c1393f4](https://github.com/PyModel/verdict-mcp/commit/c1393f45c38f5e1d2e9c17d3a4171ad0cf90c7f2))
* opt in to Verdict's isolated decision mode ([#16](https://github.com/PyModel/verdict-mcp/issues/16)) ([5ccea34](https://github.com/PyModel/verdict-mcp/commit/5ccea342d028b66f7d0ab1b264200336c77961a4))


### Bug Fixes

* validate questions before sending a request ([#18](https://github.com/PyModel/verdict-mcp/issues/18)) ([f37c4a1](https://github.com/PyModel/verdict-mcp/commit/f37c4a13ca833d658dc4bd2cdc68328450916aa3))

## [0.3.0](https://github.com/PyModel/verdict-mcp/compare/agent-tools-v0.2.0...agent-tools-v0.3.0) (2026-12-01)


### Features

* name the calling agent in X-Verdict-Client ([#12](https://github.com/PyModel/verdict-mcp/issues/12)) ([1aae09b](https://github.com/PyModel/verdict-mcp/commit/1aae09b09f0c66eecd00433f4e0d49f83834fb3d))

## [0.2.0](https://github.com/PyModel/verdict-mcp/compare/agent-tools-v0.1.0...agent-tools-v0.2.0) (2026-12-01)


### Features

* let tools judge images from local files or data URLs ([d75d2fb](https://github.com/PyModel/verdict-mcp/commit/d75d2fb9a2e63ef7a7607fa3f34f77a54970f651))
* share one answer check and accept each model's answer shape ([cd94f31](https://github.com/PyModel/verdict-mcp/commit/cd94f318ccec53b068c3ec628291bf5be968d810))


### Bug Fixes

* keep inferred scores in range and retry oversize error bodies ([cd94f31](https://github.com/PyModel/verdict-mcp/commit/cd94f318ccec53b068c3ec628291bf5be968d810))
