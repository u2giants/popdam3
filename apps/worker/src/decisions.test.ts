import test from "node:test";
import assert from "node:assert/strict";
import { decideChoice, isDecisionModel } from "./decisions.js";
import { isModelNotInPoolError, setModelPoolForTests } from "./model-pool.js";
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

test("malformed decision answers are refused so the backup model is tried", async () => {
  const ask = (answer: unknown) => decideChoice({
    model: "subq-direct/subq-snap-1.3", apiKey: "k", state: "s", instructions: "i", criteria: { Wall: "w" },
    fetchImpl: (async () => Response.json({ answers: { answer } })) as unknown as typeof fetch,
  });
  await assert.rejects(ask({ choice: "constructor", probabilities: { constructor: 0.9 } }), /no valid choice/);
  for (const probabilities of [undefined, {}, { Wall: 1.5 }, { Wall: -0.1 }, { Wall: "0.9" }]) {
    await assert.rejects(ask({ choice: "Wall", probabilities }), /no valid probability/);
  }
  assert.deepEqual(await ask({ choice: "Wall", probabilities: { Wall: 1 } }), { choice: "Wall", probability: 1 });
});

test("a decision model outside the Model Pool is refused before any request", async () => {
  setModelPoolForTests({ openrouter: ["liquid/d1.3-ultra"] });
  let calls = 0;
  try {
    await assert.rejects(decideChoice({
      model: "subq-direct/subq-snap-1.3", apiKey: "k", state: "s", instructions: "i", criteria: { Wall: "w" },
      fetchImpl: (async () => { calls++; return new Response(); }) as unknown as typeof fetch,
    }), (e: unknown) => isModelNotInPoolError(e));
    assert.equal(calls, 0);
  } finally {
    setModelPoolForTests(null);
  }
});
