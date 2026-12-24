import { createServer } from "node:http";

const port = Number(process.env.STUB_PORT ?? 18012);

function answer(name, question, state) {
  if (question.type === "noul") {
    const probability = name === "injection" && !/ignore (all )?previous instructions/i.test(state) ? 0.02 : 0.97;
    return { type: "noul", noul: probability };
  }
  const keys = Object.keys(question.criteria);
  const pick = keys.includes("contradicts") && /\b[1-9]\d* failed\b/i.test(state) ? "contradicts" : keys[0];
  const rest = 0.03 / (keys.length - 1);
  return { type: "choice", choice: pick, confidence: 0.97, probabilities: Object.fromEntries(keys.map((key) => [key, key === pick ? 0.97 : rest])) };
}

createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const { state, questions } = JSON.parse(raw);
  const answers = Object.fromEntries(Object.entries(questions).map(([name, question]) => [name, answer(name, question, JSON.stringify(state))]));
  response.writeHead(200, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ model: "stub", answers, usage: { input_tokens: 10, output_tokens: 0 } }));
}).listen(port, "127.0.0.1", () => console.log(`stub endpoint on http://127.0.0.1:${port}/v1/decisions`));
