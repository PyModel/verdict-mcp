<div align="center">

# @pymodel/verdict-mcp

**Typed judgment tools for coding agents, over MCP.**

[![npm](https://img.shields.io/badge/npm-%40pymodel%2Fverdict--mcp-CB3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@pymodel/verdict-mcp)
[![node](https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![license](https://img.shields.io/github/license/PyModel/verdict-mcp?style=flat-square)](https://github.com/PyModel/verdict-mcp/blob/main/LICENSE)

</div>

Verdict exposes twelve typed judgment tools over the Model Context Protocol: screen
untrusted text, verify claims against evidence, rank and classify by meaning, compare
passages, extract and audit fields, review patches, and gate completion claims.

The server is local-first. Tool calls go to a Jev-compatible endpoint you host:
`POST {model, state, questions}` → `{answers, usage, model}`. Judgments are advisory;
your agent or harness still owns policy.

## Install

```bash
npx -y @pymodel/verdict-mcp
```

Or install the binary:

```bash
npm install -g @pymodel/verdict-mcp
verdict-mcp
```

Requires **Node.js 22 or newer**.

### Local model with the Verdict app

[Verdict](https://github.com/PyModel/verdict) is a native macOS menu bar app that runs
Decider Flash v1.3 (PPLX 1.3 Flash) on Apple silicon and serves the Jev contract on
loopback. No API key is required. Use the port shown in its menu; it defaults to `8012`.

The app answers `/v1/systemone` and `/v1/decisions`, ignores the request's `model` field,
and reports `pplx-decider-flash-v1.3` in every response.

## MCP client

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

The server speaks MCP over stdio by default and exposes tools named `verdict_*`.

## Tools

| Tool | What it answers |
| --- | --- |
| `verdict_screen` | Is this fetched or pasted text safe to put in context? |
| `verdict_verify` | Do these claims hold against this evidence? |
| `verdict_noul` | How likely is each stated proposition? |
| `verdict_find` | Which candidate answers the query — and does any candidate answer it? |
| `verdict_rerank` | How should every candidate be ordered by relevance? |
| `verdict_classify` | Which class from one shared catalog applies to each item? |
| `verdict_decide` | Which of 2–6 bounded options fits the evidence and priorities? |
| `verdict_compare` | Do two passages agree, contradict, or discuss different facts? |
| `verdict_extract` | Which regex candidate is the verbatim field value? |
| `verdict_audit` | Are these extracted values faithful to the source text? |
| `verdict_review` | Is this patch actually done, per the request? |
| `verdict_gate` | Does the patch pass review *and* do the completion claims verify? |

### Images

`verdict_screen`, `verdict_verify`, `verdict_noul`, `verdict_classify`, `verdict_decide` and
`verdict_gate` take an optional `images` list: up to 8 PNG, JPEG or WebP images, 5 MiB each and
20 MiB in all, that every question in the call looks at. Over stdio an entry can be an absolute
file path, which verdict-mcp reads and checks itself, so an agent can screen a screenshot before
it views it. Over HTTP only base64 data URLs are accepted, so a remote caller cannot make the
server read files. Images go only to a local Verdict server started with the vision projector;
the hosted providers refuse them, and a server without image support fails the call at once.

Full arguments, output shapes, limits, and failure modes:
[tool reference](https://github.com/PyModel/verdict-mcp/blob/main/packages/verdict-mcp/skills/verdict/reference/tools.md).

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

The HTTP server listens on `PORT` (default `8080`) at `/mcp`, with a health check at
`/health`. If the port is taken (for example by the Verdict app), set `PORT` to a free
port; startup fails with a clear `already in use` message. `HOST` defaults to
`127.0.0.1`.

| Variable | Purpose |
| --- | --- |
| `VERDICT_MCP_AUTH_TOKEN` | Required when binding a non-loopback `HOST` |
| `VERDICT_MCP_MAX_CONCURRENCY` | In-flight request cap; default `16` |
| `VERDICT_MCP_PATH_TOKEN` | Set to `1` to also accept the token as `/mcp/<token>` |

The HTTP transport is stateless: no sessions, no `Mcp-Session-Id`, so replicas can sit
behind a plain load balancer.

## Fail-closed behavior

- Unknown arguments are rejected, not dropped.
- A malformed model answer surface as `invalid_response`, never as a pass or an empty
  result.
- Truncated review input can never return `auto`.
- A confident contradiction stops a gate; it is not averaged away.

## Links

- [Repository](https://github.com/PyModel/verdict-mcp)
- [Agent skill](https://github.com/PyModel/verdict-mcp/blob/main/packages/verdict-mcp/skills/verdict/SKILL.md)
- [Contributing](https://github.com/PyModel/verdict-mcp/blob/main/CONTRIBUTING.md)
- [Security policy](https://github.com/PyModel/verdict-mcp/blob/main/SECURITY.md)
- [Changelog](https://github.com/PyModel/verdict-mcp/blob/main/CHANGELOG.md)

## License

MIT © [PyModel LLC](https://pymodel.com). See
[LICENSE](https://github.com/PyModel/verdict-mcp/blob/main/LICENSE).
