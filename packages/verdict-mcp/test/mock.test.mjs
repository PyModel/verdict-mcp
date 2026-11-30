// Deterministic coverage against a local mock of the Jev endpoint: pins tool
// behavior and wire payloads with controlled answers, so the tests do not
// depend on live model behavior or an API key.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { SUBJECT_CRITERIA } from "../dist/lib.js";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const serverPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));

// undefined omits the answers key; null is sent explicitly.
// response overrides for non-happy-path cases: status (non-2xx, or a function
// of the 1-based request count for retry sequences), raw (verbatim body
// string), usage (null omits the key), model (echoed field), hang (truthy or
// a function of the count: never answer, so the deadline or the caller's
// abort decides how the request ends), reset (destroy the socket instead of
// answering: an ambiguous network failure), and stall (send headers and a
// partial body, then never finish).
async function withMock(answers, fn, extraEnv = {}, response = {}) {
  const requests = [];
  const http = createServer((req, res) => {
    // A client that aborts mid-body (byte-ceiling, deadline, cancellation)
    // surfaces as a socket error here; swallow it so the test process survives.
    req.on("error", () => {});
    res.on("error", () => {});
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      requests.push({ method: req.method, path: req.url, headers: req.headers, body: JSON.parse(raw) });
      const count = requests.length;
      const hang = typeof response.hang === "function" ? response.hang(count) : response.hang;
      if (hang) return; // never respond
      const status = typeof response.status === "function" ? response.status(count) : (response.status ?? 200);
      const reset = typeof response.reset === "function" ? response.reset(count) : response.reset;
