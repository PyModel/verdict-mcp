// End-to-end: spawn the built server over stdio and call every tool against
// the live local Jev endpoint. Skipped unless JEV_API_BASE_URL is set.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { PROBABILITY_SUM_TOLERANCE } from "../dist/lib.js";

const serverPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const hasEndpoint = Boolean(process.env.JEV_API_BASE_URL);

async function withClient(fn) {
  const client = new Client({ name: "verdict-mcp-e2e", version: "0.1.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    // The SDK filters the environment to a safe subset by default, which drops
    // the endpoint settings. Forward what this server needs explicitly.
    env: {
      JEV_API_BASE_URL: process.env.JEV_API_BASE_URL ?? "",
      ...(process.env.JEV_API_KEY ? { JEV_API_KEY: process.env.JEV_API_KEY } : {}),
      ...(process.env.VERDICT_MCP_MODEL ? { VERDICT_MCP_MODEL: process.env.VERDICT_MCP_MODEL } : {}),
    },
  });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

