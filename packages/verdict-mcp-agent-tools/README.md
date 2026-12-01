<div align="center">

# @pymodel/verdict-mcp-agent-tools

**Transport and question builders for [Verdict-mcp](https://github.com/PyModel/verdict-mcp).**

[![npm](https://img.shields.io/badge/npm-%40pymodel%2Fverdict--mcp--agent--tools-CB3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@pymodel/verdict-mcp-agent-tools)
[![node](https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![license](https://img.shields.io/github/license/PyModel/verdict-mcp?style=flat-square)](https://github.com/PyModel/verdict-mcp/blob/main/LICENSE)

</div>

The transport layer behind Verdict-mcp, usable on its own. It selects an endpoint from
the environment, sends Jev question envelopes, validates every reply per question, and
fails closed instead of throwing on malformed model output.

## Install

```bash
npm install @pymodel/verdict-mcp-agent-tools
```

## What it provides

- `resolveTransport(env)`: picks a transport from the environment. A configured
  `JEV_API_BASE_URL` selects `local` first; `JEV_PROVIDER` can force `local`, `typesafe`,
  `openrouter`, `cloudflare`, or `vercel`.
- `ask(input, config)`: runs a transport and validates the reply per question before
  returning it. Failures return `{ ok: false, code, message }` instead of throwing.
- `checkChoice`, `checkNoul`, `checkScore` and their `read*` forms: the answer checks `ask`
  and the MCP server share. Probabilities must cover exactly the criteria and sum to 1 within
  rounding, and a choice must be within 0.01 of the maximum. A choice without a `choice` field
  takes the maximum, a noul without `noul` reads `probabilities.true`, a missing `type` is
  accepted, and a score may be either the expected level or the median level, which is what
  some models return.
- `choice`, `noul`, `score`: builders for the `{ type, instructions, criteria }` question
  shape.
- Transport types: `JevTransport`, `JevTransportInput`, `JevTransportReply`, `AskResult`,
  `JevAnswer`.

## Example

```ts
import { ask, resolveTransport } from "@pymodel/verdict-mcp-agent-tools";

const transport = resolveTransport({
  JEV_API_BASE_URL: "http://127.0.0.1:9000/v1/systemone",
});

const reply = await transport.ask({
  state: { text: "A customer requests a refund." },
  questions: {
    refund: {
      type: "noul",
      instructions: "Is this a refund request?",
    },
  },
  model: "jev-latest",
  signal: new AbortController().signal,
});
```

`JEV_API_KEY` is optional and is sent as a bearer token when set. The local transport
bounds the whole request with `VERDICT_MCP_REQUEST_TIMEOUT_MS` (default `600000`), retries
`408`, `409`, `429`, and `5xx` other than `501` up to `VERDICT_MCP_MAX_ATTEMPTS` (default `3`), and rejects
response bodies over 1 MB. An input longer than the server reads per request is not retried: `ask`
returns `input_too_large` with the input's token count and the server's limit. The TypeSafe transport retries the same transient statuses; the
other providers do not retry.

## Development

```bash
npm ci
npm run build
npm test
```

Run these from the repository root with `-w @pymodel/verdict-mcp-agent-tools`, or from
this directory after install.

## License

MIT © [PyModel LLC](https://pymodel.com). See
[LICENSE](https://github.com/PyModel/verdict-mcp/blob/main/LICENSE).
