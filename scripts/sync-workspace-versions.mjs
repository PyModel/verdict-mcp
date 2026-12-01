import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const TOOLS = "@pymodel/verdict-mcp-agent-tools";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const write = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

const root = read("package.json");
const server = read("packages/verdict-mcp/package.json");
const tools = read("packages/verdict-mcp-agent-tools/package.json");
const range = `^${tools.version}`;
const changes = [];

if (server.version !== root.version) {
  changes.push(`packages/verdict-mcp version ${server.version} -> ${root.version}`);
  server.version = root.version;
}
if (server.dependencies[TOOLS] !== range) {
  changes.push(`${TOOLS} range ${server.dependencies[TOOLS]} -> ${range}`);
  server.dependencies[TOOLS] = range;
}
if (changes.length > 0) write("packages/verdict-mcp/package.json", server);

execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"], { stdio: "inherit" });

const lock = read("package-lock.json");
const stale = [
  ["", root.version],
  ["packages/verdict-mcp", root.version],
  ["packages/verdict-mcp-agent-tools", tools.version],
].filter(([path, version]) => lock.packages[path]?.version !== version);
if (stale.length > 0) {
  console.error(`package-lock.json still has stale versions: ${stale.map(([path]) => path || "root").join(", ")}`);
  process.exit(1);
}
console.log(changes.length > 0 ? changes.join("\n") : "Workspace versions already agree.");
