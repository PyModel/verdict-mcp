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

Verdict MCP lets your coding agent check its work against evidence. For example, it can
compare a claim that all tests passed with the actual test log and flag a failed test.

It connects your agent to [Verdict](https://github.com/PyModel/verdict) through the
Model Context Protocol (MCP). The agent decides what to do with the result.

## Key features

- Check claims against documents, logs, or screenshots.
- Find relevant passages, compare answers, and check extracted values.
- Review a code change against the original request.
- Run checks on your Mac with the Verdict app. You can also configure another provider.

## Quickstart

You need **Node.js 22 or newer** and an MCP client. For local use, open Verdict on
an Apple silicon Mac, choose a model, and wait for **Ready**.

### Install

```bash
npm install -g @pymodel/verdict-mcp@latest
```

### Connect your agent

Add this entry to your client's MCP settings. Use the port shown in Verdict's menu
if it differs from the example.

```json
{
  "mcpServers": {
    "verdict": {
      "command": "verdict-mcp",
      "env": {
        "JEV_API_BASE_URL": "http://127.0.0.1:8012/v1/systemone"
      }
    }
  }
}
```

Restart the client. Check that it lists the Verdict tools. If the client cannot find
`verdict-mcp`, set `command` to the full path of the installed executable.

Verdict uses the model selected in the app. For [Clef 2 Q4](https://huggingface.co/py-model/clef-2-GGUF),
install both files and leave `VERDICT_MCP_DECISION_MODE` unset.

## Basic usage

Give your agent the evidence and tell it what to check.

| What you want to know | Tool |
| --- | --- |
| Does the test log support the claim that every test passed? | `verdict_verify` |
| Which paragraph answers the customer's question? | `verdict_find` |
| Does the patch cover everything in the request? | `verdict_review` |

For a test result, read the log before you accept the agent's conclusion.
A model can miss a failure.

[All 12 tools](REFERENCE.md#tools) · [Settings](REFERENCE.md#configuration) · [HTTP setup](REFERENCE.md#http-mode) · [Development](REFERENCE.md#development)

## License

MIT © [PyModel LLC](https://pymodel.com). See [LICENSE](LICENSE).
