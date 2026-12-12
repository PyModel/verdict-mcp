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

## What is Verdict MCP?

Verdict MCP connects your coding agent to [Verdict](https://github.com/PyModel/verdict) through the Model Context Protocol (MCP).

- Check a claim like “All tests passed” against the actual test log.
- Give your agent text, documents or screenshots as evidence.
- See which claims the evidence supports, contradicts or leaves unanswered.

## How it works

| 01 | 02 | 03 | 04 | 05 |
|:---:|:---:|:---:|:---:|:---:|
| [![Check a claim](assets/guide/01.svg)](assets/guide/01.svg) | [![Two evidence checks](assets/guide/02.svg)](assets/guide/02.svg) | [![Screen incoming text](assets/guide/03.svg)](assets/guide/03.svg) | [![Review the evidence](assets/guide/04.svg)](assets/guide/04.svg) | [![Connect your agent](assets/guide/05.svg)](assets/guide/05.svg) |

```mermaid
flowchart LR
    A[Agent] --> B[Verdict MCP] --> C[Verdict] --> D[Result]
```

| Stage | What it does | Input → Output |
| --- | --- | --- |
| Agent | Sends a claim and its source | Claim and log → Tool call |
| Verdict MCP | Asks how the log relates to the claim | Tool call → Questions |
| Verdict | Scores the answers on your Mac | Questions and log → Probabilities |
| Result | Reports the verdict and whether to review it | Probabilities → Recommendation |

1. Give the agent a test log and ask it to check the claim with `verdict_verify`.
2. Verdict MCP checks whether the log supports the claim and refers to the same subject.
3. Read the log if the result says `review`. A confident result can also mean the claim is false.

## Key features

- **Verification** · Check claims against evidence with `verdict_verify`.
- **Search** · Find the passage that answers a question with `verdict_find`.
- **Review** · Compare a patch with the original request using `verdict_review`.
- **Screening** · Use `verdict_screen` for a `pass`, `review`, `block` or `skip` recommendation.

## Quickstart

Use **Node.js 22 or newer** and an MCP client. For local use, open Verdict on an Apple silicon Mac.
Choose a model and wait for **Ready**.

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

### Basic usage

Ask your agent to use `verdict_verify` to check “All tests passed” against a test log. If the result says `contradicted`, look for the failure in the log.

[All 12 tools](REFERENCE.md#tools) · [Settings](REFERENCE.md#configuration) · [HTTP setup](REFERENCE.md#http-mode) · [Development](REFERENCE.md#development)

## Repository structure

```text
packages/    MCP server and agent tools
benchmarks/  Performance checks
scripts/     Development tools
```

## License

MIT © [PyModel LLC](https://pymodel.com). See [LICENSE](LICENSE).
