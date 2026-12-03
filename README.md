<p align="center">
  <img src="assets/banner.svg" alt="Verdict MCP" width="100%">
</p>

<p align="center">
  <a href="https://github.com/PyModel/verdict-mcp/actions/workflows/ci.yml"><img src="https://github.com/PyModel/verdict-mcp/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@pymodel/verdict-mcp"><img src="https://img.shields.io/npm/v/%40pymodel%2Fverdict-mcp?logo=npm&logoColor=white&color=CB3837" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@pymodel/verdict-mcp"><img src="https://img.shields.io/npm/dt/%40pymodel%2Fverdict-mcp?label=downloads&color=CB3837" alt="npm downloads"></a>
  <a href="https://hits.sh/github.com/PyModel/verdict-mcp/"><img src="https://hits.sh/github.com/PyModel/verdict-mcp.svg?label=visitors&color=555555" alt="Visitors"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white" alt="Node 22+"></a>
  <a href="https://modelcontextprotocol.io"><img src="https://img.shields.io/badge/MCP-compatible-6E56CF" alt="MCP compatible"></a>
  <a href="https://github.com/PyModel/verdict"><img src="https://img.shields.io/badge/server-Verdict-3478F6?logo=apple&logoColor=white" alt="Verdict server"></a>
</p>

Twelve MCP tools for the calls agents get wrong: checking a claim against evidence,
screening untrusted text, choosing by meaning, reviewing a patch, and gating "done".

## Why Verdict

Agents read, infer, and declare success — and are confidently wrong at exactly the moments
that matter. Verdict adds a separate, typed judgment layer over MCP:

- **Fail-closed tool validation.** Tools check model answers before using them. The
  [December 2026 verification](#local-benchmark-results) identified two provider error paths
  that can still return success.
- **Local-first.** Tool calls go to a Jev-compatible endpoint you host — the Verdict app on
  Apple silicon, or any compatible server. Nothing is sent to a third party unless you
  configure a provider.
- **Deterministic where it counts.** Thresholds, score math, id handling, argument
  validation, and gate policy live in code; the model only supplies judgments.
- **Bounded inputs.** Every tool has explicit caps, so one call cannot silently spend an
  unbounded amount of context or money.

Verdict advises. Your agent or harness still owns policy.

## Tools

| Tool | What it answers |
| --- | --- |
| `verdict_screen` | Is this fetched or pasted text safe to put in context? Injection, substance, relevance. |
| `verdict_verify` | Do these claims hold against this evidence? |
| `verdict_noul` | How likely is each stated proposition? |
| `verdict_find` | Which candidate answers the query — and does any candidate answer it at all? |
| `verdict_rerank` | How should every candidate be ordered by relevance? |
| `verdict_classify` | Which class from one shared catalog applies to each item? |
| `verdict_decide` | Which of 2–6 bounded options best fits the evidence and priorities? |
| `verdict_compare` | Do two passages agree, contradict, or discuss different facts? |
| `verdict_extract` | Which regex candidate is the verbatim field value? |
| `verdict_audit` | Are these extracted values faithful to the source text? |
| `verdict_review` | Is this patch actually done, per the request? |
| `verdict_gate` | Does the patch pass review *and* do the "tests pass" claims verify? |

Per-tool arguments, output shapes, limits, and failure modes:
[`skills/verdict/reference/tools.md`](packages/verdict-mcp/skills/verdict/reference/tools.md).

## Install

```bash
npx -y @pymodel/verdict-mcp@latest
```

Or install globally for instant offline startup (checks for new releases once every 24 hours in the background and prints a stderr notice when an update is available):

```bash
npm install -g @pymodel/verdict-mcp
verdict-mcp
verdict-mcp --upgrade
```

Requires **Node.js 22 or newer** and a server that speaks the Jev contract:
`POST {model, state, questions}` → `{answers, usage, model}`.

### Local model with the Verdict app

[Verdict](https://github.com/PyModel/verdict) is a native macOS menu bar app that runs
**Decider Flash v1.3** (PPLX 1.3 Flash) on Apple silicon and serves the same contract on
loopback. No hosted provider, no API key, nothing leaves the machine.

1. Launch Verdict with the model files in place.
2. Read the port from the menu; it defaults to `8012`.
3. Set `JEV_API_BASE_URL` to `http://127.0.0.1:<port>/v1/systemone`.

The app also answers `/v1/decisions`, ignores the request's `model` field, and reports
`pplx-decider-flash-v1.3` in every response.

### MCP client

```json
{
  "mcpServers": {
    "verdict": {
      "command": "npx",
      "args": ["-y", "@pymodel/verdict-mcp@latest"],
      "env": {
        "JEV_API_BASE_URL": "http://127.0.0.1:8012/v1/systemone"
      }
    }
  }
}
```

Use `@pymodel/verdict-mcp@latest` with `npx` to pull new releases automatically on fresh sessions, or install globally (`npm install -g @pymodel/verdict-mcp`) and set `"command": "verdict-mcp"` for zero registry latency and offline startup (`verdict-mcp --upgrade` to update).

From a source checkout, point the client at the built entry instead:

```json
{
  "mcpServers": {
    "verdict": {
      "command": "node",
      "args": ["/absolute/path/to/verdict-mcp/packages/verdict-mcp/dist/index.js"],
      "env": {
        "JEV_API_BASE_URL": "http://127.0.0.1:8012/v1/systemone"
      }
    }
  }
}
```

The server speaks MCP over stdio by default. The client key (`verdict` above) is yours to
choose; the tools are always named `verdict_*`. Any Jev-compatible endpoint works; the
Verdict app is the zero-dependency local option.

## Configuration

| Variable | Purpose |
| --- | --- |
| `JEV_API_BASE_URL` | Required local endpoint URL |
| `JEV_API_KEY` | Optional bearer token for the local endpoint |
| `JEV_PROVIDER` | Force a provider: `local`, `typesafe`, `openrouter`, `cloudflare`, or `vercel` |
| `VERDICT_MCP_MODEL` | Model slug for providers that route by model; default `jev-latest`. The Verdict app ignores it. |
| `VERDICT_MCP_REQUEST_TIMEOUT_MS` | Whole-request deadline; default `600000`, since a 27B model can take minutes on a long input |
| `VERDICT_MCP_MAX_ATTEMPTS` | Attempts for 408, 409, 429, and 5xx other than 501; default `3` |
| `VERDICT_MCP_CLIENT` | Agent name sent to the local endpoint in `X-Verdict-Client`, so the Verdict app can show which agent made each request; default is the name the MCP client reports (for example `claude-code`) |
| `VERDICT_MCP_DECISION_MODE` | **Experimental**: may change or be removed after 2027-03-31. `isolated` asks the local Verdict server to read each input once for all of a tool's questions: much faster for many questions about a long text, but a few answers shift slightly. `separate`, the server default, answers each question on its own. Unset sends no mode. `usage.mode` in each result shows which mode the server used; a server without isolated mode omits it and answers in separate mode. |
| `VERDICT_MCP_SCORE_LOG` | **Experimental**, off by default; may change or be removed after 2027-03-31. Absolute path of a JSON Lines file. Each `verdict_screen` that returns a result, `ok` or `invalid_response`, appends its status, probabilities, action, thresholds, provider, model, mode, and the size of its input (`chars`, `images`); a call that fails upstream writes no record. The screened text, purpose and images are never written. The file is created with mode 600. A failed write warns once on stderr and never fails the screen; a relative path stops the server at startup. |
| `VERDICT_MCP_SCREEN_SIDE` | **Experimental**, off by default; may change or be removed after 2027-03-31. `shadow` logs a learned side score for each `verdict_screen` on text with no purpose and no images, and never changes the result. After the screen returns, one extra isolated-mode request asks the screen's own questions plus six frozen side questions. Its score, the threshold and the action it would have taken go to `VERDICT_MCP_SCORE_LOG`, joined to the screen's record by `screen_id`; the text is never written. At most one shadow request runs at a time. It starts only after 3 s with no other request in flight, and only when recent traffic suggests it will finish before the next request; up to 8 wait, and any more are logged as `dropped`. `shadow` needs `VERDICT_MCP_SCORE_LOG`, the local Verdict server, and `VERDICT_MCP_DECISION_MODE` unset or `separate`; otherwise the server stops at startup. `off`, or unset, sends nothing extra. A screen that arrives while a shadow request runs shares the GPU with it: see [Shadow mode cost](#shadow-mode-cost). |
| `VERDICT_MCP_NO_UPDATE_CHECK` | Set to `1` to disable the non-blocking 24h background npm update notice (automatically off in `CI` and offline-safe) |
| `VERDICT_MCP_TRANSPORT` | Set to `http` to start the HTTP transport instead of stdio |

### Shadow mode cost

Once a shadow request starts, it runs to the end on the server, even if verdict-mcp drops it. A screen that arrives
while it runs shares the GPU with it. To keep that rare, a queued shadow request starts only when both hold:

- there have been 3 s with no other request in flight;
- in at least 80% of the recent idle gaps that lasted that long, it would have finished before the next request.

Its duration is predicted from earlier shadow requests on inputs of a similar size. A request that does not fit waits
for a longer pause. Up to 8 wait; any more are logged as `dropped`.

Measured on 2026-12-02 on an Apple M5 Max (128 GB) shared with other work. Other processes kept the GPU busy 8–68% of
the time (median 28%). The model was Flash v1.3 (`Q8_0`), served by Verdict's server with isolated mode; verdict-mcp was
at `5e97cf3`, on Node 24. One verdict-mcp over MCP stdio screened 50 texts from a prompt-injection evaluation set, with
`shadow` on. The table counts the screens during which a shadow request was running, and for how long.

| Time between screens | Screens a shadow request overlapped | Longest overlap | Shadow scores logged |
| --- | ---: | ---: | ---: |
| 5 s | 2 of 50, both among the first 6 screens | 1.47 s | 25 of 50, 25 dropped |
| random, mean 5 s | 7 of 50 | 1.79 s | 50 of 50 |
| 2 s | 0 of 50 | — | 8 of 50, 42 dropped |
| none | 0 of 50 | — | 8 of 50, 42 dropped |

A screen that overlaps a shadow request can take up to about the overlap longer. With a screen every 5 s, overlaps
stop once the runner has seen a few gaps; under the GPU load above, half the shadow requests never fitted and were
dropped. With random gaps, a screen can still arrive early and meet a running request.

Shadow mode never changed a result: with the same input bytes, all 50 actions matched the run with shadow off. The
change in p95 latency between shadow off and on is not reported. On this shared machine, two runs with shadow off
differed by 1.1 s at p95, more than any shadow effect.

## HTTP mode

```bash
npx -y @pymodel/verdict-mcp --http
```

The server listens on `PORT` (default `8080`) at `/mcp`, with a health check at `/health`.
If that port is taken (for example by the Verdict app), set `PORT` to a free port; startup
fails with a clear `already in use` message instead of crashing.
`HOST` defaults to `127.0.0.1`. Binding a non-loopback address requires
`VERDICT_MCP_AUTH_TOKEN`; see the
[server README](packages/verdict-mcp/README.md#http-mode) for path-token and concurrency
settings.

## Local benchmark results

Measured on December 3, 2026 with Node.js 24.22.2 on macOS arm64, comparing
`5d94d9e` with `32fbff4`. The [paired benchmark record](benchmarks/2026-12-03.md)
includes the six live batch timings and the regex comparison method.

| Workload | Before, median | After, median | Speedup |
| --- | ---: | ---: | ---: |
| Prepare regex candidates for 32 fields sharing one pattern over 48,400 characters | 802.212 ms | 0.538 ms | 1,491× |
| Complete eight simultaneous identical live decisions | 5,402 ms | 682 ms | 7.92× |

The regex comparison timed preprocessing before the model call. Across ten warm runs per
revision, candidate lists matched exactly and p95 fell from 1,046.949 ms to 0.878 ms.
For the live comparison, each revision ran three batches. Coalescing reduced upstream
requests from eight per batch to one.

| Additional measurements at `32fbff4` | p50 | p95 |
| --- | ---: | ---: |
| Prepare 32 distinct regex fields on the same document | 9.266 ms | 11.946 ms |
| Load eight local image files, 2,500,000 bytes each | 5.619 ms | 6.078 ms |
| Load the same images from data URLs | 17.105 ms | 18.750 ms |
| Start the CLI and print `--version` | 40.052 ms | 51.128 ms |
| Run a judged hook against a mock provider | 193.010 ms | 194.191 ms |
| Repeat an exact question in the runtime's opt-in cache (20 warm hits) | 0.015 ms | 0.020 ms |

One uncached live question took **702.9 ms**, including HTTP and provider work. On a
document of about 5 KB, one 12-question request took **7,952 ms** in separate mode and
**813.6 ms** in isolated mode. Each mode ran once. Answer calibration across modes
remains unverified.

**Verification at this revision:** 364 offline tests passed, one live-only check was
skipped, and all 21 live end-to-end checks passed against the local endpoint. Build,
typecheck and both package dry-runs passed. Separate review fixtures found that the
local and Cloudflare providers can accept malformed response envelopes, and that the
opt-in cache can replay an invalid answer until expiry.

To benchmark **your current built checkout**, set the URL to your Verdict app’s
listening port. The script times one live batch of eight identical calls per
invocation; it does not compare Git revisions. `npm run test:baseline` then runs
the live end-to-end tests against the same endpoint.

```bash
export JEV_API_BASE_URL=http://127.0.0.1:8080/v1/decisions
node scripts/bench-verdict.mjs
npm run test:baseline
```

## Development

```bash
git clone https://github.com/PyModel/verdict-mcp.git
cd verdict-mcp
npm ci
npm run build
npm test
```

| Command | Purpose |
| --- | --- |
| `npm run build` | Build both packages |
| `npm run typecheck` | Type-check the workspace |
| `npm test` | Offline unit, mock, HTTP, server, and hook suites |
| `npm run test:e2e` | Live server test; needs `JEV_API_BASE_URL` |
| `npm run test:live` | Live transport test; needs endpoint and credentials |
| `npm run pack:check` | Verify both npm tarballs without publishing |

Repository layout:

| Path | Purpose |
| --- | --- |
| `packages/verdict-mcp` | MCP server, tools, stdio + HTTP transports |
| `packages/verdict-mcp-agent-tools` | Transport layer, question builders, reply validation |

## Documentation

- [Tool reference](packages/verdict-mcp/skills/verdict/reference/tools.md)
- [Agent skill](packages/verdict-mcp/skills/verdict/SKILL.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Changelog](CHANGELOG.md)
- [Releasing](RELEASING.md)

## License

MIT © [PyModel LLC](https://pymodel.com). See [LICENSE](LICENSE).
