import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setModelPoolForTests } from "../model-pool.js";
import { setCentralModelsForTests, setSharedPopdamKeysForTests } from "../shared-ai-config.js";
import { handleShortenItemDescriptions } from "./item-short-description.js";

const META = "meta-direct/sample-meta-model";
const SUBQ = "subq-direct/subq-savant-1.4";

const metaReply = (label: string) => Response.json({
  status: "completed",
  output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ short_description: label }) }] }],
});
const subqReply = (label: string) => new Response(
  `data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ short_description: label }) } }] })}\n\ndata: [DONE]\n`,
);

function setup(t: TestContext, options: {
  primary?: string; fallback: string | null; meta: () => Response; subq: () => Response; keys?: Record<string, string>; pool?: unknown;
}) {
  setSharedPopdamKeysForTests(options.keys ?? { meta: "meta-key", subq: "subq-key" });
  setModelPoolForTests(options.pool ?? { "meta-direct": [META], "subq-direct": [SUBQ] });
  setCentralModelsForTests(options.primary ? { item_short_description: { primary: options.primary, fallback: options.fallback } } : {});
  t.after(() => { setSharedPopdamKeysForTests(null); setModelPoolForTests(null); setCentralModelsForTests(null); });
  const calls: string[] = [];
  const saved: Array<Record<string, unknown>> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.hostname === "api.meta.ai") { calls.push("meta"); return options.meta(); }
    if (url.hostname === "api.subq.ai") { calls.push("subq"); return options.subq(); }
    if (url.pathname === "/rest/v1/style_groups") {
      if (init?.method === "PATCH") { saved.push(JSON.parse(String(init.body))); return new Response(null, { status: 204 }); }
      return Response.json([{ id: "g1", item_description: "Printed MDF wall plaque 14x14", item_short_description_source: null, item_short_description_input: null }]);
    }
    return Response.json(null);
  });
  return { calls, saved };
}

test("a primary answer is saved without calling the backup", async (t) => {
  const { calls, saved } = setup(t, { primary: META, fallback: SUBQ, meta: () => metaReply("Wall Plaque"), subq: () => subqReply("Backup Plaque") });
  const result = await handleShortenItemDescriptions({ status: "running" });
  assert.equal(result.shortened, 1, JSON.stringify(result));
  assert.deepEqual(calls, ["meta"]);
  assert.equal(saved[0].item_short_description, "Wall Plaque");
  assert.equal(saved[0].item_short_description_model, META);
});

test("an invalid primary label is replaced by the backup's label and model name", async (t) => {
  const { calls, saved } = setup(t, { primary: META, fallback: SUBQ, meta: () => metaReply("x".repeat(60)), subq: () => subqReply("Backup Plaque") });
  const result = await handleShortenItemDescriptions({ status: "running" });
  assert.equal(result.shortened, 1, JSON.stringify(result));
  assert.equal(calls.at(-1), "subq");
  assert.equal(saved[0].item_short_description, "Backup Plaque");
  assert.equal(saved[0].item_short_description_model, SUBQ);
});

test("a Meta outage on the backup holds the cursor for the automatic retry", async (t) => {
  const { saved } = setup(t, { primary: SUBQ, fallback: META, keys: { meta: "meta-key", subq: "subq-key" }, subq: () => subqReply(""), meta: () => new Response("model unavailable", { status: 503 }) });
  const result = await handleShortenItemDescriptions({ status: "running" });
  assert.equal(result.ok, false);
  assert.match(String(result.error), /503 provider unavailable/);
  assert.equal(result.nextOffset, undefined);
  assert.deepEqual(saved, []);
});

test("a primary model outside the Model Pool stops the run and never uses the backup", async (t) => {
  const { calls, saved } = setup(t, { primary: META, fallback: SUBQ, pool: { "subq-direct": [SUBQ] }, meta: () => metaReply("Wall Plaque"), subq: () => subqReply("Backup Plaque") });
  const result = await handleShortenItemDescriptions({ status: "running" });
  assert.equal(result.ok, false);
  assert.match(String(result.error), /not in the Model Pool/);
  assert.deepEqual(calls, []);
  assert.deepEqual(saved, []);
});

test("no model chosen in the portal writes nothing and names where to choose one", async (t) => {
  const { calls, saved } = setup(t, { fallback: SUBQ, meta: () => metaReply("Wall Plaque"), subq: () => subqReply("Backup Plaque") });
  await assert.rejects(handleShortenItemDescriptions({ status: "running" }), /CENTRAL_MODEL_NOT_SET.*POP Admin Portal/);
  assert.deepEqual(calls, []);
  assert.deepEqual(saved, []);
});

test("a backup cleared in the portal stays cleared", async (t) => {
  const { calls, saved } = setup(t, { primary: META, fallback: null, meta: () => metaReply("x".repeat(60)), subq: () => subqReply("Backup Plaque") });
  const result = await handleShortenItemDescriptions({ status: "running" });
  assert.notEqual(result.shortened, 1);
  assert.ok(!calls.includes("subq"));
  assert.deepEqual(saved, []);
});
