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

