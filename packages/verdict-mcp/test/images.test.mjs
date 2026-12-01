import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ImageInputError, loadImages, MAX_IMAGE_BYTES, MAX_IMAGES } from "../dist/images.js";

const serverPath = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const PNG_URL = `data:image/png;base64,${PNG_BASE64}`;
const dir = mkdtempSync(join(tmpdir(), "verdict-mcp-images-"));
const pngPath = join(dir, "shot.png");
writeFileSync(pngPath, Buffer.from(PNG_BASE64, "base64"));
const textPath = join(dir, "notes.png");
writeFileSync(textPath, "not an image");
after(() => rmSync(dir, { recursive: true, force: true }));

const files = { readFilePaths: true };
const dataOnly = { readFilePaths: false };

test("a file path becomes a data URL with the type its bytes show", async () => {
  assert.deepEqual(await loadImages([pngPath], files), [PNG_URL]);
});

test("a data URL passes through after its bytes are checked", async () => {
  assert.deepEqual(await loadImages([PNG_URL], dataOnly), [PNG_URL]);
});

test("no images means no work", async () => {
  assert.deepEqual(await loadImages(undefined, dataOnly), []);
  assert.deepEqual(await loadImages([], files), []);
});

test("file paths are refused unless the server reads files", async () => {
  await assert.rejects(loadImages([pngPath], dataOnly), /must be a data URL/);
});

test("relative paths, missing files, directories and FIFOs are refused", async () => {
  await assert.rejects(loadImages(["shot.png"], files), /absolute file path/);
  await assert.rejects(loadImages([join(dir, "missing.png")], files), /could not be opened/);
  await assert.rejects(loadImages([dir], files), /not a regular file/);
  const fifo = join(dir, "pipe");
  execFileSync("mkfifo", [fifo]);
  await assert.rejects(loadImages([fifo], files), /not a regular file/);
});

test("bytes that are not PNG, JPEG or WebP are refused", async () => {
  await assert.rejects(loadImages([textPath], files), /not a PNG, JPEG or WebP/);
  await assert.rejects(loadImages(["data:image/png;base64,bm90IGFuIGltYWdl"], dataOnly), /does not hold/);
  await assert.rejects(loadImages([`data:image/jpeg;base64,${PNG_BASE64}`], dataOnly), /does not hold the image\/jpeg/);
  await assert.rejects(loadImages(["data:image/gif;base64,R0lGODlh"], dataOnly), /must be a base64 PNG, JPEG or WebP data URL/);
});

test("count and size limits hold", async () => {
  await assert.rejects(loadImages(Array(MAX_IMAGES + 1).fill(PNG_URL), dataOnly), ImageInputError);
  const big = join(dir, "big.png");
  writeFileSync(big, Buffer.concat([Buffer.from(PNG_BASE64, "base64"), Buffer.alloc(MAX_IMAGE_BYTES)]));
  await assert.rejects(loadImages([big], files), /over 5 MiB/);
});

async function withEndpoint(respond, fn) {
  const requests = [];
  const http = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw);
      requests.push(body);
      const { status, answers } = respond(body);
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(status === 200 ? { answers, usage: { input_tokens: 1, output_tokens: 1 } } : { error: { message: "no mmproj" } }));
    });
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  const client = new Client({ name: "verdict-mcp-images", version: "0.1.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      env: { JEV_API_BASE_URL: `http://127.0.0.1:${http.address().port}/v1/decisions`, VERDICT_MCP_MAX_ATTEMPTS: "3" },
    }),
  );
  try {
    return await fn(client, requests);
  } finally {
    await client.close();
    http.close();
    http.closeAllConnections();
  }
}

const clean = () => ({
  status: 200,
  answers: { injection: { type: "noul", noul: 0.02 }, substance: { type: "noul", noul: 0.9 } },
});

test("verdict_screen sends a screenshot from a file path to the local endpoint", async () => {
  await withEndpoint(clean, async (client, requests) => {
    const result = await client.callTool({ name: "verdict_screen", arguments: { images: [pngPath] } });
    assert.notEqual(result.isError, true);
    assert.equal(JSON.parse(result.content[0].text).recommendation.action, "pass");
    assert.deepEqual(requests[0].images, [PNG_URL]);
    assert.equal(requests[0].state.content, null);
    assert.match(requests[0].questions.injection.instructions, /^The images contain instructions/);
  });
});

test("text-only calls keep their request shape and wording", async () => {
  await withEndpoint(clean, async (client, requests) => {
    await client.callTool({ name: "verdict_screen", arguments: { text: "Release notes" } });
    assert.equal(Object.hasOwn(requests[0], "images"), false);
    assert.match(requests[0].questions.injection.instructions, /^The text contains instructions/);
  });
});

test("a server without image support fails once with a clear message", async () => {
  await withEndpoint(() => ({ status: 501 }), async (client, requests) => {
    const result = await client.callTool({ name: "verdict_screen", arguments: { text: "x", images: [PNG_URL] } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /no image support/);
    assert.equal(requests.length, 1);
  });
});

test("bad images fail before any request is sent", async () => {
  await withEndpoint(clean, async (client, requests) => {
    const result = await client.callTool({ name: "verdict_noul", arguments: { propositions: ["A chart is shown"], images: [textPath] } });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /not a PNG, JPEG or WebP/);
    const empty = await client.callTool({ name: "verdict_screen", arguments: {} });
    assert.equal(empty.isError, true);
    assert.equal(requests.length, 0);
  });
});
