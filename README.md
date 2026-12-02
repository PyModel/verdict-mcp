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

- **Fail-closed by default.** A malformed model answer is an explicit `invalid_response`,
  never a clean pass, an empty ranking, or a quiet no-match.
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
npx -y @pymodel/verdict-mcp
```

Or install the binary:

```bash
npm install -g @pymodel/verdict-mcp
verdict-mcp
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
      "args": ["-y", "@pymodel/verdict-mcp"],
      "env": {
        "JEV_API_BASE_URL": "http://127.0.0.1:8012/v1/systemone"
      }
    }
  }
}
```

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
| `VERDICT_MCP_SCREEN_SIDE` | **Experimental**, off by default; may change or be removed after 2027-03-31. `shadow` logs a learned side score for each `verdict_screen` on text with no purpose and no images, and never changes the result. After the screen returns, one extra isolated-mode request asks the screen's own questions plus six frozen side questions. Its score, the threshold and the action it would have taken go to `VERDICT_MCP_SCORE_LOG`, joined to the screen's record by `screen_id`; the text is never written. At most one shadow request runs at a time. It starts only after 3 s with no other request in flight, up to 8 wait, and any more are logged as `dropped`. `shadow` needs `VERDICT_MCP_SCORE_LOG`, the local Verdict server, and `VERDICT_MCP_DECISION_MODE` unset or `separate`; otherwise the server stops at startup. `off`, or unset, sends nothing extra. It slows the slowest screens when screens arrive about every 5 s: see [Shadow mode cost](#shadow-mode-cost). |
| `VERDICT_MCP_TRANSPORT` | Set to `http` to start the HTTP transport instead of stdio |

### Shadow mode cost

Measured on 2026-12-02 on an Apple M5 Max (128 GB). The model was Flash v1.3 (`Q8_0`), served by Verdict's server with
isolated mode (built at Verdict `a413183`); verdict-mcp was at `3ae265e`, on Node 24. Each run started a fresh
verdict-mcp over MCP stdio and screened the same 50 texts from a prompt-injection evaluation set, in the same order:
once with `VERDICT_MCP_SCREEN_SIDE` off, once with `shadow`. Both runs screened identical bytes and returned the same
action for all 50 texts. The added p95 is the change in the caller's 95th-percentile `verdict_screen` latency, with a
paired-bootstrap 90% interval.

| Time between screens | Median, off → shadow | p95, off → shadow | Added p95 (90% interval) | Shadow scores logged |
| --- | ---: | ---: | ---: | ---: |
| 5 s | 321 → 356 ms | 2,314 → 2,996 ms | +682 ms (+158 to +741) | 50 of 50 |
| random, mean 5 s | 328 → 356 ms | 2,376 → 3,204 ms | +829 ms (−23 to +1,477) | 50 of 50 |
| 2 s | 332 → 343 ms | 3,003 → 3,040 ms | +36 ms (+18 to +101) | 8 of 50, 42 dropped |
| none | 389 → 384 ms | 3,191 → 3,203 ms | +11 ms (−16 to +100) | 8 of 50, 42 dropped |

A shadow request starts after 3 s with no screen in flight, and it runs to the end once started. With a screen about
every 5 s, the next screen often arrives while it runs and shares the GPU with it, which slows the slowest screens.
When screens come faster than every 3 s, no shadow request starts until traffic pauses: 8 wait, and the rest are
dropped.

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
