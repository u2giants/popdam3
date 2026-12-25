import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { setModelPoolForTests } from "../model-pool.js";
import { setProviderRegistryForTests } from "../provider-registry.js";
import { setCentralModelsForTests, setSharedPopdamKeysForTests } from "../shared-ai-config.js";

// Every test loads its own copy of the handler: the chosen models are cached for a minute.
let copy = 0;
const loadHandler = async (): Promise<typeof import("./erp.js")> => import(`./erp.js?case=${++copy}`);

const LIQUID = "liquid/d1.3-ultra";
const SNAP = "subq-direct/subq-snap-1.3";
const POOL = { openrouter: [LIQUID], "subq-direct": [SNAP] };

type Answer = (host: string) => Response;
const unsure = () => Response.json({ answers: { answer: { choice: "Wall", probabilities: { Wall: 0.4 } } } });
const wall = () => Response.json({ answers: { answer: { choice: "Wall", probabilities: { Wall: 0.9 } } } });
const down = () => new Response("down", { status: 500 });

function setup(t: TestContext, answer: Answer, options: {
  keys?: Record<string, string>; pool?: unknown; models?: Record<string, { primary: string; fallback?: string | null }>;
  failing?: string;
} = {}) {
  setSharedPopdamKeysForTests(options.keys ?? { openrouter: "or-key", subq: "subq-key" });
  setModelPoolForTests(options.pool ?? POOL);
  setProviderRegistryForTests({});
  setCentralModelsForTests(options.models ?? { erp_classification_batch: { primary: LIQUID, fallback: SNAP } });
  t.after(() => { setSharedPopdamKeysForTests(null); setModelPoolForTests(null); setCentralModelsForTests(null); });
  const providerCalls: Array<{ host: string; auth: string | null }> = [];
  const saved: Array<Record<string, unknown>> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.hostname === "openrouter.ai" || url.hostname === "api.subq.ai") {
      providerCalls.push({ host: url.hostname, auth: new Headers(init?.headers).get("Authorization") });
      return answer(url.hostname);
    }
    if (options.failing && url.pathname === `/rest/v1/${options.failing}`) return Response.json({ message: "boom" }, { status: 400 });
    switch (url.pathname) {
      case "/rest/v1/admin_config":
        return Response.json(null);
      case "/rest/v1/plm_item_list":
        return Response.json([1, 2].map((n) => ({
          id: `item-${n}`, source_id: `erp-${n}`, source_system: "coldlion", division_code: "D",
          style_number: `SKU-${n}`, item_description: `Printed canvas number ${n}`, mg_category: "",
        })));
      case "/rest/v1/pim_item_picker":
        return Response.json([1, 2].map((n) => ({ item_id: `canonical-${n}`, item_number: `erp-${n}`, source_system: "coldlion", division_code: "D" })));
      case "/rest/v1/assets":
        return Response.json([1, 2].map((n) => ({ sku: `SKU-${n}`, division_code: "D" })));
      case "/rest/v1/style_groups":
        return Response.json([]);
      case "/rest/v1/product_category_predictions":
        if (init?.method === "POST") saved.push(JSON.parse(String(init.body)));
        return Response.json(saved.map((row) => ({
          plm_item_id: (row.input_context as { style_number: string }).style_number.replace("SKU", "canonical"), status: row.status,
        })));
      default:
        return Response.json(null);
    }
  });
  return { providerCalls, saved };
}

test("the backup model sorts items when only its key is configured", async (t) => {
  const { providerCalls, saved } = setup(t, wall, { keys: { subq: "subq-key" } });
  const { handleClassifyErpCategories } = await loadHandler();
  const result = await handleClassifyErpCategories({ status: "running" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.classified, 2);
  assert.deepEqual(new Set(providerCalls.map((c) => c.host)), new Set(["api.subq.ai"]));
  assert.equal(saved[0].ai_model, SNAP);
});

test("an Anthropic-only setup sends nothing to any sorting provider", async (t) => {
  const { providerCalls } = setup(t, wall, { keys: { anthropic: "anthropic-key" } });
  const { handleClassifyErpCategories } = await loadHandler();
  const result = await handleClassifyErpCategories({ status: "running" });
  assert.equal(result.ok, false);
  assert.deepEqual(providerCalls, []);
});

test("a Stop pressed while the model answers saves nothing", async (t) => {
  let stopped = false;
  const { providerCalls, saved } = setup(t, () => { stopped = true; return wall(); });
  const { handleClassifyErpCategories } = await loadHandler();
  const result = await handleClassifyErpCategories({ status: "running" }, async () => !stopped);
  assert.equal(result.done, false);
  assert.equal(providerCalls.length, 1);
  assert.deepEqual(saved, []);
});

test("an item both models fail keeps the cursor and is retried, never reported as done", async (t) => {
  let calls = 0;
  const { saved } = setup(t, () => (++calls === 1 ? unsure() : calls <= 3 ? down() : wall()));
  const { handleClassifyErpCategories } = await loadHandler();
  const result = await handleClassifyErpCategories({ status: "running" });
  assert.equal(saved.length, 1);
  assert.equal(result.ok, false);
  assert.equal(result.done, false);
  assert.equal(result.nextOffset, undefined);
  assert.equal(result.error_code, "dependency_timeout");
  assert.equal(result.failed, 1);
  // The retry sorts only the failed item; the first one now waits for a person.
  const retry = await handleClassifyErpCategories({ status: "running", cursor: result.nextOffset as string | undefined });
  assert.equal(retry.ok, true, retry.error);
  assert.equal(retry.classified, 1);
  assert.deepEqual(saved.map((row) => [(row.input_context as { style_number: string }).style_number, row.status]), [["SKU-1", "pending"], ["SKU-2", "auto_applied"]]);
});

test("a primary model outside the Model Pool stops the run and never uses the backup", async (t) => {
  const { providerCalls, saved } = setup(t, wall, { pool: { "subq-direct": [SNAP] } });
  const { handleClassifyErpCategories } = await loadHandler();
  await assert.rejects(handleClassifyErpCategories({ status: "running" }), /not in the Model Pool/);
  assert.deepEqual(providerCalls, []);
  assert.deepEqual(saved, []);
});

test("a SubQ model chosen for per-item sorting is refused before its key goes anywhere", async (t) => {
  const { providerCalls } = setup(t, wall, {
    models: { text_classification: { primary: "subq-direct/subq-savant-1.4" }, erp_classification_batch: { primary: "custom/per-item" } },
  });
  const { handleClassifyErpCategories } = await loadHandler();
  const result = await handleClassifyErpCategories({ status: "running" });
  assert.equal(result.ok, false);
  assert.match(String(result.error), /cannot sort items one at a time/);
  assert.deepEqual(providerCalls, []);
});

test("product codes are not descriptions, but joined-up labels are", async () => {
  const { isUnclassifiable } = await loadHandler();
  const item = (item_description: string | null) => ({ item_description, style_number: "S", source_id: "X" });
  for (const code of [null, "", "MFZ93SWYD01", "ABC-1234", "ABCD-1234", "AB12_34"]) assert.equal(isUnclassifiable(item(code)), true, String(code));
  for (const label of ["8x10-Photo-Frame", "Canvas_12x16", "MDF block 4x4"]) assert.equal(isUnclassifiable(item(label)), false, label);
});

for (const failing of ["assets", "style_groups", "product_category_predictions"]) {
  test(`nothing is sorted or paid for when ${failing} cannot be read`, async (t) => {
    const { providerCalls, saved } = setup(t, wall, { failing });
    const { handleClassifyErpCategories } = await loadHandler();
    const result = await handleClassifyErpCategories({ status: "running" });
    assert.equal(result.ok, false);
    assert.equal(result.done, false);
    assert.match(String(result.error), /boom/);
    assert.equal(providerCalls.length, 0);
    assert.equal(saved.length, 0);
  });
}
