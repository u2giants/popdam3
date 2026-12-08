import test from "node:test";
import assert from "node:assert/strict";
import { decideChoice, isDecisionModel } from "./decisions.js";
import { resetProviderRegistryForTests, setProviderRegistryForTests } from "./provider-registry.js";

test("isDecisionModel recognises decision-only ids", () => {
  assert.equal(isDecisionModel("liquid/d1.3-ultra"), true);
  assert.equal(isDecisionModel("subq-direct/subq-snap-1.3"), true);
  assert.equal(isDecisionModel("subq-direct/subq-savant-1.4"), false);
  assert.equal(isDecisionModel("z-ai/glm-5.3-flash"), false);
});

test("SubQ Snap goes to the SubQ decisions route with the prefix stripped", async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ answers: { answer: { choice: "Wall", probabilities: { Wall: 0.9, Clock: 0.1 } } } }));
  }) as unknown as typeof fetch;
  const r = await decideChoice({ model: "subq-direct/subq-snap-1.3", apiKey: "k", state: "s", instructions: "i", criteria: { Wall: "w", Clock: "c" }, fetchImpl });
  assert.deepEqual(r, { choice: "Wall", probability: 0.9 });
  assert.equal(calls[0].url, "https://api.subq.ai/v1/systemone");
  assert.equal(calls[0].body.model, "subq-snap-1.3");
});

test("OpenRouter decision call carries registry routing and rejects unknown choices", async () => {
  setProviderRegistryForTests({});
  try {
    let sent: Record<string, unknown> = {};
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ answers: { answer: { choice: "Nope" } } }));
    }) as unknown as typeof fetch;
    await assert.rejects(decideChoice({ model: "liquid/d1.3-ultra", apiKey: "k", state: "s", instructions: "i", criteria: { Wall: "w" }, fetchImpl }), /no valid choice/);
    assert.deepEqual(sent.provider, { sort: "price" });
  } finally {
    resetProviderRegistryForTests();
  }
});
