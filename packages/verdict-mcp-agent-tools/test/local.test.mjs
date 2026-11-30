import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, resolveTransport } from "../dist/index.js";

const questions = { refund: { type: "noul", instructions: "Does the customer ask for a refund?" } };
const answer = { refund: { type: "noul", noul: 0.93 } };

async function withEndpoint(handler, run) {
  const requests = [];
  const http = await import("node:http");
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const request = { method: req.method, url: req.url, headers: req.headers, body: JSON.parse(body) };
      requests.push(request);
      handler(request, res, requests.length);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await run(`http://127.0.0.1:${server.address().port}/v1/systemone`, requests);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const reply = (res, payload, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
};

