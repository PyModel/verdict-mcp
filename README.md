<div align="center">

# Verdict-mcp

**Typed judgment tools for coding agents.**

Twelve MCP tools for the calls agents get wrong: checking a claim against evidence,
screening untrusted text, choosing by meaning, reviewing a patch, and gating "done".

[![CI](https://github.com/PyModel/verdict-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/PyModel/verdict-mcp/actions/workflows/ci.yml)
[![npm](https://img.shields.io/badge/npm-%40pymodel%2Fverdict--mcp-CB3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@pymodel/verdict-mcp)
[![node](https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![license](https://img.shields.io/github/license/PyModel/verdict-mcp?style=flat-square)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-compatible-6E56CF?style=flat-square)](https://modelcontextprotocol.io)

</div>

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

