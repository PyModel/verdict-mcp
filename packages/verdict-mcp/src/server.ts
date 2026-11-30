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
  MAX_ITEM_CHARS,
  MAX_ITEMS,
  MAX_REQUIREMENTS,
  MAX_CANDIDATES,
  MAX_CANDIDATE_CHARS,
  PROBABILITY_SUM_TOLERANCE,
  SCORE_MEAN_TOLERANCE,
  MAX_GATE_CLAIMS,
  MAX_GATE_EVIDENCE_CHARS,
  MAX_GATE_EVIDENCE_ITEMS,
  MAX_PROPOSITIONS,
  MAX_PROPOSITION_CHARS,
  MAX_NOUL_TOTAL_CHARS,
  MAX_CLAIM_CHARS,
  MAX_REVIEW_DOC_CHARS,
  MAX_REVIEW_FILES,
  MAX_REVIEW_FILES_TOTAL_CHARS,
  MAX_REVIEW_FILE_PATH_CHARS,
  normalizeEvidence,
  rankCandidates,
  requireCompleteContext,
  resolvePolicyThresholds,
  REVIEW_WEIGHTS,
  reviewAction,
  reviewComposite,
  COMPARE_RELATIONS,
  ASPECT_RELATIONS,
  MAX_COMPARE_ASPECTS,
  MAX_EXTRACT_FIELDS,
  MAX_EXTRACT_TOTAL_CHARS,
  MAX_AUDIT_RECORDS,
  MAX_AUDIT_REQUEST_CHARS,
  MAX_AUDIT_VALUE_CHARS,
  MAX_RERANK_CANDIDATES,
  MAX_RERANK_TOTAL_CHARS,
  rerankByScore,
  runRegex,
  RELATION_TO_VERDICT,
  screenRecommendation,
  truncate,
  verifyAction,
  VERIFY_CLAIM_CRITERIA,
  worstAction,
} from "./lib.js";

