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

test("local transport sends the standard envelope and omits auth without a key", async () => {
  await withEndpoint((request, res) => reply(res, { answers: answer, usage: { input_tokens: 4, output_tokens: 2 }, model: "local-model" }), async (url, requests) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: url });
    assert.equal(transport.name, "local");
    const response = await transport.ask({ state: { text: "one charge twice" }, questions, model: "jev-latest", signal: new AbortController().signal });
    assert.deepEqual(response.answers, answer);
    assert.deepEqual(response.usage, { input_tokens: 4, output_tokens: 2 });
    assert.equal(response.model, "local-model");
    assert.equal(requests[0].method, "POST");
    assert.equal(requests[0].url, "/v1/systemone");
    assert.equal(requests[0].headers.authorization, undefined);
    assert.deepEqual(requests[0].body, { model: "jev-latest", state: { text: "one charge twice" }, questions });
  });
});

test("local transport sends a bearer key when configured", async () => {
  await withEndpoint((request, res) => reply(res, { answers: answer, usage: { input_tokens: 1, output_tokens: 1 } }), async (url, requests) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: url, JEV_API_KEY: "local-secret" });
    await transport.ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal });
    assert.equal(requests[0].headers.authorization, "Bearer local-secret");
  });
});

test("local transport retries the not-processed allowlist and surfaces a fixed status otherwise", async () => {
  await withEndpoint((_request, res, count) => {
    if (count === 1) return reply(res, { error: "busy" }, 503);
    reply(res, { answers: answer, usage: { input_tokens: 1, output_tokens: 1 } });
  }, async (url, requests) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_MAX_ATTEMPTS: "2" });
    const response = await transport.ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal });
    assert.deepEqual(response.answers, answer);
    assert.equal(requests.length, 2);
  });
  await withEndpoint((_request, res) => reply(res, { error: "body-secret" }, 400), async (url, requests) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: url });
    await assert.rejects(
      transport.ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal }),
      (error) => error.message === "Jev endpoint 400" && !error.message.includes("body-secret"),
    );
    assert.equal(requests.length, 1);
  });
});

test("local transport rejects malformed envelopes instead of crediting them", async () => {
  for (const payload of [[], { answers: [] }, { answers: answer, usage: { input_tokens: -1, output_tokens: 0 } }, { answers: answer, model: 1 }]) {
    await withEndpoint((_request, res) => reply(res, payload), async (url) => {
      const transport = resolveTransport({ JEV_API_BASE_URL: url });
      await assert.rejects(
        transport.ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal }),
        /invalid response/,
      );
    });
  }
});

test("local transport is selected by ask and returns a validated answer", async () => {
  await withEndpoint((_request, res) => reply(res, { answers: answer, usage: { input_tokens: 3, output_tokens: 1 } }), async (url) => {
    const result = await ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal }, { env: { JEV_API_BASE_URL: url } });
    assert.equal(result.ok, true, result.ok ? "" : result.message);
    assert.equal(result.provider, "local");
    assert.deepEqual(result.answer, answer);
  });
});

test("local transport names the calling agent in X-Verdict-Client", async () => {
  await withEndpoint((request, res) => reply(res, { answers: answer, usage: { input_tokens: 1, output_tokens: 1 } }), async (url, requests) => {
    const signal = new AbortController().signal;
    const transport = resolveTransport({ JEV_API_BASE_URL: url });
    await transport.ask({ state: null, questions, model: "jev-latest", signal, client: "claude-code" });
    await transport.ask({ state: null, questions, model: "jev-latest", signal });
    await transport.ask({ state: null, questions, model: "jev-latest", signal, client: "  \u0000\r\n  " });
    await transport.ask({ state: null, questions, model: "jev-latest", signal, client: "bad\r\nX-Injected: 1 " + "x".repeat(100) });
    assert.equal(requests[0].headers["x-verdict-client"], "claude-code");
    assert.equal(requests[1].headers["x-verdict-client"], undefined);
    assert.equal(requests[2].headers["x-verdict-client"], undefined);
    assert.equal(requests[3].headers["x-injected"], undefined);
    assert.ok(requests[3].headers["x-verdict-client"].startsWith("badX-Injected: 1 x"));
    assert.equal(requests[3].headers["x-verdict-client"].length, 64);
  });
});

test("VERDICT_MCP_CLIENT overrides the agent name the MCP client reports", async () => {
  await withEndpoint((request, res) => reply(res, { answers: answer, usage: { input_tokens: 1, output_tokens: 1 } }), async (url, requests) => {
    const transport = resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_CLIENT: "my-agent" });
    await transport.ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal, client: "claude-code" });
    assert.equal(requests[0].headers["x-verdict-client"], "my-agent");
  });
});

test("VERDICT_MCP_DECISION_MODE sends the mode and the reply reports the server's mode", async () => {
  await withEndpoint((request, res) => reply(res, { answers: answer, usage: { input_tokens: 2, output_tokens: 0 }, mode: request.body.mode ?? "separate" }), async (url, requests) => {
    const signal = new AbortController().signal;
    const isolated = await resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_DECISION_MODE: " isolated " }).ask({ state: null, questions, model: "jev-latest", signal });
    const separate = await resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_DECISION_MODE: "separate" }).ask({ state: null, questions, model: "jev-latest", signal });
    const unset = await resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_DECISION_MODE: "" }).ask({ state: null, questions, model: "jev-latest", signal });
    assert.equal(requests[0].body.mode, "isolated");
    assert.equal(requests[1].body.mode, "separate");
    assert.equal(Object.hasOwn(requests[2].body, "mode"), false);
    assert.equal(isolated.mode, "isolated");
    assert.equal(separate.mode, "separate");
    assert.equal(unset.mode, "separate");
    const result = await ask({ state: null, questions, model: "jev-latest", signal }, { env: { JEV_API_BASE_URL: url, VERDICT_MCP_DECISION_MODE: "isolated" } });
    assert.equal(result.ok, true, result.ok ? "" : result.message);
    assert.equal(result.mode, "isolated");
  });
});

test("a per-request mode overrides VERDICT_MCP_DECISION_MODE for that request only", async () => {
  await withEndpoint((request, res) => reply(res, { answers: answer, usage: { input_tokens: 2, output_tokens: 0 }, mode: request.body.mode ?? "separate" }), async (url, requests) => {
    const signal = new AbortController().signal;
    const unset = resolveTransport({ JEV_API_BASE_URL: url });
    const isolated = await unset.ask({ state: null, questions, model: "jev-latest", signal, mode: "isolated" });
    await unset.ask({ state: null, questions, model: "jev-latest", signal });
    const separateEnv = resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_DECISION_MODE: "separate" });
    await separateEnv.ask({ state: null, questions, model: "jev-latest", signal, mode: "isolated" });
    await separateEnv.ask({ state: null, questions, model: "jev-latest", signal });
    assert.equal(requests[0].body.mode, "isolated");
    assert.equal(isolated.mode, "isolated");
    assert.deepEqual(requests[1].body, { model: "jev-latest", state: null, questions });
    assert.equal(requests[2].body.mode, "isolated");
    assert.equal(requests[3].body.mode, "separate");
  });
});

test("a server without isolated mode leaves the reply's mode unset", async () => {
  await withEndpoint((_request, res) => reply(res, { answers: answer, usage: { input_tokens: 2, output_tokens: 0 } }), async (url, requests) => {
    const response = await resolveTransport({ JEV_API_BASE_URL: url, VERDICT_MCP_DECISION_MODE: "isolated" }).ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal });
    assert.equal(requests[0].body.mode, "isolated");
    assert.equal(Object.hasOwn(response, "mode"), false);
  });
});

test("an invalid VERDICT_MCP_DECISION_MODE or reply mode is rejected", async () => {
  for (const env of [{ VERDICT_MCP_DECISION_MODE: "joint" }, { VERDICT_MCP_DECISION_MODE: "Isolated" }, { JEV_PROVIDER: "local", VERDICT_MCP_DECISION_MODE: "joint" }]) {
    assert.throws(() => resolveTransport({ JEV_API_BASE_URL: "http://127.0.0.1:1/v1/decisions", ...env }), /VERDICT_MCP_DECISION_MODE must be unset, empty, separate, or isolated/);
  }
  const rejected = await ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal }, { env: { JEV_API_BASE_URL: "http://127.0.0.1:1/v1/decisions", VERDICT_MCP_DECISION_MODE: "joint" } });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, "configuration_error");
  await withEndpoint((_request, res) => reply(res, { answers: answer, usage: { input_tokens: 1, output_tokens: 0 }, mode: 2 }), async (url) => {
    await assert.rejects(
      resolveTransport({ JEV_API_BASE_URL: url }).ask({ state: null, questions, model: "jev-latest", signal: new AbortController().signal }),
      /mode must be absent or a string/,
    );
  });
});
