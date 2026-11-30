// verdict-mcp server: Jev as MCP judgment tools.
//
// Purpose-built tools instead of a raw API passthrough — the question
// design lives here so every agent thread gets well-formed judgments:
//
//   verdict_verify   — check claims against evidence (citation-check pattern)
//   verdict_screen   — guardrail fetched/external text before it enters context
//   verdict_noul     — calibrated probability for stated propositions
//   verdict_find     — semantic search over candidates, no embeddings required
//   verdict_classify — batch-assign items to classes from a shared catalog
//   verdict_decide   — bounded multi-candidate decision with requirement checks
//   verdict_rerank   — score every candidate's relevance, return them sorted
//   verdict_compare  — pairwise fact relation, optionally per named aspect
//   verdict_extract  — regex candidates, Jev picks the right verbatim value
//   verdict_audit   — per-value failure-mode battery over extracted values
//   verdict_review   — score a proposed diff before the task is called done
//   verdict_gate     — review a patch and verify completion claims in one call

import { McpServer } from "@modelcontextprotocol/server";
import { choice, noul, score } from "@pymodel/verdict-mcp-agent-tools";
import { z } from "zod";
import { createRequire } from "node:module";
import {
  classificationDecision,
  claimAction,
  contradictsRecommendation,
  DECIDE_ESCAPE_HATCHES,
  DEFAULT_COMPOSITE_FLOOR,
  DEFAULT_SUBJECT_AT,
  SUBJECT_CRITERIA,
  ensureUniqueIds,
  existsVerdict,
  hasNonEmptyEvidence,
  isRecord,
  marginOf,
  MAX_CANDIDATES_DECIDE,
  MAX_CLASSES,
