import test from "node:test";
import assert from "node:assert/strict";
import { buildErpItemPrompt, ERP_DECISION_CRITERIA, validateErpClassification } from "./erp.js";
import { ERP_OWNER_RULINGS } from "./erp-subq-batch.js";

test("the per-item classification prompt includes the shared owner rulings", () => {
  const prompt = buildErpItemPrompt({ style_number: "S1", item_description: "MDF sign with easel back" }, {});
  assert.ok(prompt.includes(ERP_OWNER_RULINGS));
});

test("countdown calendars are described as Tabletop and perpetual calendars as Workspace", () => {
  assert.match(ERP_DECISION_CRITERIA.Tabletop, /countdown calendars/);
  assert.doesNotMatch(ERP_DECISION_CRITERIA.Tabletop, /perpetual calendars/);
  assert.match(ERP_DECISION_CRITERIA.Workspace, /perpetual calendars/);
  assert.doesNotMatch(ERP_DECISION_CRITERIA.Workspace, /countdown/);
  assert.match(ERP_OWNER_RULINGS, /Countdown calendars are Tabletop/);
});

test("ERP classification accepts a complete valid result", () => {
  assert.deepEqual(validateErpClassification({ category: "Wall", confidence: 0.9, rationale: "Wall-mounted canvas" }), { category: "Wall", confidence: 0.9, rationale: "Wall-mounted canvas" });
});

test("ERP classification rejects unknown categories and invalid fields", () => {
  assert.throws(() => validateErpClassification({ category: "Furniture", confidence: 0.9, rationale: "x" }), /category/);
  assert.throws(() => validateErpClassification({ category: "Wall", confidence: 2, rationale: "x" }), /confidence/);
  assert.throws(() => validateErpClassification({ category: "Wall", confidence: 0.9, rationale: " " }), /rationale/);
});

import { applyErpKeysetPage, erpKeysetAfter } from "./erp.js";

class FakeQuery {
  constructor(public rows: Array<{ id: string }>, public calls: string[] = [], private after: string | null = null, private max = Infinity) {}
  order(column: string, options: { ascending: boolean }) { this.calls.push(`order:${column}:${options.ascending}`); return this; }
  gt(column: string, value: string) { this.calls.push(`gt:${column}:${value}`); this.after = value; return this; }
  limit(count: number) { this.calls.push(`limit:${count}`); this.max = count; return this; }
  result() { return [...this.rows].sort((a, b) => a.id.localeCompare(b.id)).filter((r) => this.after === null || r.id > this.after).slice(0, this.max); }
}

test("ERP keyset cursor ignores legacy numeric offsets", () => {
  assert.equal(erpKeysetAfter(undefined), null);
  assert.equal(erpKeysetAfter(300), null);
  assert.equal(erpKeysetAfter(""), null);
  assert.equal(erpKeysetAfter("abc"), "abc");
});

test("ERP keyset paging orders by unique id and resumes strictly after the cursor", () => {
  assert.deepEqual(applyErpKeysetPage(new FakeQuery([]), null, 100).calls, ["order:id:true", "limit:100"]);
  assert.deepEqual(applyErpKeysetPage(new FakeQuery([]), "id-5", 100).calls, ["order:id:true", "gt:id:id-5", "limit:100"]);
});

test("ERP keyset paging neither skips nor repeats rows when rows are inserted mid-run", () => {
  const rows = ["b", "d", "f", "h", "j"].map((id) => ({ id }));
  const seen: string[] = [];
  let after: string | null = null;
  for (let page = 0; page < 10; page++) {
    const batch = applyErpKeysetPage(new FakeQuery(rows), after, 2).result();
    if (batch.length === 0) break;
    seen.push(...batch.map((r) => r.id));
    after = batch[batch.length - 1].id;
    if (page === 0) rows.push({ id: "a" }, { id: "e" });
  }
  assert.deepEqual(seen, ["b", "d", "e", "f", "h", "j"]);
});

import { buildErpApplyPayload, parseErpApplyResults, type ErpApplyPlan } from "./erp.js";
import { setSharedPopdamKeysForTests } from "../shared-ai-config.js";
// Provider keys come only from the central store; serve fixtures in its place.
setSharedPopdamKeysForTests({ meta: "fixture-meta-key", openrouter: "test" });

test("ERP apply payload keeps plan order and fields", () => {
  const plans = [
    { item: { id: "1", style_number: "S1", division_code: "D" }, updates: { mg01_code: "A" }, classificationSource: "erp", confidence: 1 },
    { item: { id: "2", style_number: "S2", division_code: null }, updates: { cover_description: "X" }, classificationSource: "ai", confidence: null },
  ] as unknown as ErpApplyPlan[];
  assert.deepEqual(buildErpApplyPayload(plans), [
    { sku: "S1", division_code: "D", updates: { mg01_code: "A" } },
    { sku: "S2", division_code: null, updates: { cover_description: "X" } },
  ]);
});

test("ERP apply results must match the item count and normalise ids", () => {
  assert.deepEqual(parseErpApplyResults([{ asset_count: 2, group_count: 1, asset_id: "a", group_id: "g" }], 1), [
    { asset_count: 2, group_count: 1, asset_id: "a", group_id: "g" },
  ]);
  assert.throws(() => parseErpApplyResults([], 1), /0 results for 1 items/);
  assert.throws(() => parseErpApplyResults(null, 1), /results for 1 items/);
});

import { ERP_MISSING_CATEGORY_OR, ERP_APPLY_MIN_PAGE_SIZE, handleApplyErpEnrichment, isErpTransientDbTimeout, nextErpApplyPageSize } from "./erp.js";
import type { OpState } from "../types.js";

test("ERP classify candidate scan treats empty-string mg_category as missing", () => {
  // The ColdLion mirror normalizes mGCategory to '' (never NULL). The scan
  // filter must cover both, or the AI path matches zero rows (u2giants/popdam3#616).
  assert.equal(ERP_MISSING_CATEGORY_OR, 'mg_category.is.null,mg_category.eq.""');
  // PostgREST parses eq."" as an empty-string match; eq.'' would match a literal two-quote string and match nothing.
});

// ── #630: transient-timeout page downsizing ─────────────────────────────────

test("only statement/lock timeouts count as transient page failures", () => {
  assert.equal(isErpTransientDbTimeout("apply_erp_item_updates failed: canceling statement due to statement timeout"), true);
  assert.equal(isErpTransientDbTimeout("apply_erp_item_updates failed: canceling statement due to lock timeout"), true);
  assert.equal(isErpTransientDbTimeout("assets lookup failed: operation timed out (57014)"), true);
  assert.equal(isErpTransientDbTimeout("assets lookup failed: relation does not exist"), false);
  assert.equal(isErpTransientDbTimeout(undefined), false);
});

test("page halving floors at ten", () => {
  assert.equal(nextErpApplyPageSize(100), 50);
  assert.equal(nextErpApplyPageSize(25), 12);
  assert.equal(nextErpApplyPageSize(12), ERP_APPLY_MIN_PAGE_SIZE);
  assert.equal(nextErpApplyPageSize(ERP_APPLY_MIN_PAGE_SIZE), ERP_APPLY_MIN_PAGE_SIZE);
});

class ErpApplyClient {
  readonly pageSizes: number[] = [];
  readonly cursors: string[] = [];
  readonly calls: string[] = [];

  constructor(private failures: number, private options: {
    at?: "plm_item_list" | "pim_item_picker" | "apply_erp_item_updates";
    message?: string;
    rejectWith?: Error;
  } = {}) {}

  schema() { return this; }

  from(table: string) {
    const query = {
      select: () => query, not: () => query, neq: () => query, order: () => query,
      eq: () => query, in: () => query, insert: () => this.response(table, []),
      gt: (_column: string, cursor: string) => { this.cursors.push(cursor); return query; },
      limit: (count: number) => { this.pageSizes.push(count); return query; },
      then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) =>
        this.response(table, this.rows(table)).then(resolve, reject),
    };
    return query;
  }

  rpc(name: string) {
    return this.response(name, [{ asset_count: 1, group_count: 0, asset_id: "asset-1" }]);
  }

  private rows(table: string) {
    if (!this.options.at || this.options.at === "plm_item_list") return [];
    if (table === "plm_item_list") {
      return [{ id: "item-1", source_id: "erp-1", source_system: "coldlion", style_number: "SKU1", division_code: "D" }];
    }
    if (table === "pim_item_picker") {
      return [{ item_id: "canonical-1", item_number: "erp-1", source_system: "coldlion", division_code: "D" }];
    }
    return [];
  }

  private async response(call: string, data: unknown[]) {
    this.calls.push(call);
    if (call === (this.options.at ?? "plm_item_list") && this.failures > 0) {
      this.failures -= 1;
      if (this.options.rejectWith) throw this.options.rejectWith;
      return { data: [], error: { message: this.options.message ?? "canceling statement due to statement timeout" } };
    }
    return { data, error: null };
  }
}

const OP_STATE: OpState = {
  status: "running",
  cursor: "22d04f21-aa69-4443-a2b2-913253903176",
  params: { mode: "apply" },
  progress: { total: 2100 },
  run_id: "run-630",
};

test("a transient-timeout page retries the same cursor at halved sizes, then succeeds", async () => {
  const client = new ErpApplyClient(2);
  const result = await handleApplyErpEnrichment(OP_STATE, client as never);
  assert.deepEqual(client.pageSizes, [100, 50, 25]);
  assert.deepEqual(client.cursors, [OP_STATE.cursor, OP_STATE.cursor, OP_STATE.cursor]);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(result.retry_page_size, 25);
});

test("non-transient page errors return immediately without downsizing", async () => {
  const client = new ErpApplyClient(1, { message: "relation does not exist" });
  const result = await handleApplyErpEnrichment(OP_STATE, client as never);
  assert.deepEqual(client.pageSizes, [100]);
  assert.equal(result.ok, false);
  assert.equal(result.error, "relation does not exist");
  assert.equal(result.retry_page_size, undefined);
});

test("downsizing parks at the floor and resumes at that size", async () => {
  const client = new ErpApplyClient(99);
  const result = await handleApplyErpEnrichment(OP_STATE, client as never);
  assert.deepEqual(client.pageSizes, [100, 50, 25, 12, 10]);
  assert.equal(result.ok, false);
  assert.match(String(result.error), /statement timeout/);
  assert.equal(result.retry_page_size, ERP_APPLY_MIN_PAGE_SIZE);

  const resumed = new ErpApplyClient(0);
  const state: OpState = { ...OP_STATE, progress: { ...OP_STATE.progress, retry_page_size: result.retry_page_size } };
  await handleApplyErpEnrichment(state, resumed as never);
  assert.deepEqual(resumed.pageSizes, [ERP_APPLY_MIN_PAGE_SIZE]);
});

test("a persisted working page size is the first size tried", async () => {
  const client = new ErpApplyClient(0);
  const state: OpState = { ...OP_STATE, progress: { total: 2100, retry_page_size: 25 } };
  const result = await handleApplyErpEnrichment(state, client as never);
  assert.deepEqual(client.pageSizes, [25]);
  assert.equal(result.ok, true);
  assert.equal(result.retry_page_size, 25);
});

test("an apply RPC timeout retries the same cursor with a smaller page", async () => {
  const client = new ErpApplyClient(1, { at: "apply_erp_item_updates" });
  const result = await handleApplyErpEnrichment(OP_STATE, client as never);
  assert.deepEqual(client.pageSizes, [100, 50]);
  assert.deepEqual(client.cursors, [OP_STATE.cursor, OP_STATE.cursor]);
  assert.equal(client.calls.filter((call) => call === "apply_erp_item_updates").length, 2);
  assert.equal(result.ok, true);
  assert.equal(result.assets_updated, 1);
  assert.equal(result.retry_page_size, 50);
});

test("a canonical ID lookup timeout throws and retries at a smaller size", async () => {
  const client = new ErpApplyClient(1, { at: "pim_item_picker", message: "canceling statement due to lock timeout" });
  const result = await handleApplyErpEnrichment(OP_STATE, client as never);
  assert.deepEqual(client.pageSizes, [100, 50]);
  assert.equal(client.calls.filter((call) => call === "pim_item_picker").length, 2);
  assert.equal(result.ok, true);
  assert.equal(result.retry_page_size, 50);
});

test("a rejected apply RPC that keeps timing out parks at the floor", async () => {
  const client = new ErpApplyClient(99, { at: "apply_erp_item_updates", rejectWith: new Error("statement timeout") });
  const result = await handleApplyErpEnrichment(OP_STATE, client as never);
  assert.deepEqual(client.pageSizes, [100, 50, 25, 12, 10]);
  assert.equal(result.ok, false);
  assert.equal(result.error, "statement timeout");
  assert.equal(result.retry_page_size, ERP_APPLY_MIN_PAGE_SIZE);
});

test("a non-timeout rejection still propagates unchanged", async () => {
  const error = new Error("relation does not exist");
  const client = new ErpApplyClient(1, { at: "pim_item_picker", rejectWith: error });
  await assert.rejects(handleApplyErpEnrichment(OP_STATE, client as never), (actual) => actual === error);
  assert.deepEqual(client.pageSizes, [100]);
});

test("handleClassifyErpCategories routes meta-direct/* text_classification via Meta Responses API", async (t) => {
  const { handleClassifyErpCategories } = await import("./erp.js");
  const metaRequests: Array<{ url: string; model: string }> = [];
  const inserted: Array<Record<string, unknown>> = [];

  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const body = () => JSON.parse(init?.body as string) as Record<string, unknown>;
    if (url.hostname === "api.meta.ai" && url.pathname === "/v1/responses") {
      const parsed = body();
      metaRequests.push({ url: url.toString(), model: String(parsed.model) });
      return Response.json({
        status: "completed",
        output: [{
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify({ category: "Wall", confidence: 0.94, rationale: "MDF wall plaque" }) }],
        }],
      });
    }
    switch (url.pathname) {
      case "/rest/v1/admin_config": {
        const keyFilter = url.searchParams.get("key") ?? "";
        if (keyFilter.includes("AI_TASK_MODELS")) return Response.json({ value: { text_classification: "meta-direct/sample-meta-model", erp_classification_batch: "custom/per-item" } });
        if (keyFilter.includes("META_API_KEY")) return Response.json({ value: "fixture-meta-key" });
        return Response.json(null);
      }
      case "/rest/v1/plm_item_list":
        return Response.json(url.searchParams.get("gt") || url.searchParams.get("id")?.startsWith("gt.")
          ? []
          : [{
              id: "item-1",
              source_id: "erp-1",
              source_system: "coldlion",
              division_code: "D",
              style_number: "SKU-META-WALL",
              item_description: "Printed MDF Wall Plaque 12x16",
              mg_category: "",
              mg01_code: "PLA",
              mg02_code: null,
              mg03_code: null,
              mg04_code: null,
              mg05_code: null,
              mg06_code: null,
            }]);
      case "/rest/v1/pim_item_picker":
        return Response.json([{ item_id: "canonical-1", item_number: "erp-1", source_system: "coldlion", division_code: "D" }]);
      case "/rest/v1/assets":
        return Response.json([{ sku: "SKU-META-WALL", division_code: "D" }]);
      case "/rest/v1/style_groups":
        return Response.json([]);
      case "/rest/v1/product_category_predictions":
        if (init?.method === "POST") {
          inserted.push(body());
          return Response.json([]);
        }
        return Response.json([]);
      default:
        throw new Error(`Unexpected request to ${url.toString()}`);
    }
  });

  const result = await handleClassifyErpCategories({ status: "running" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.classified, 1);
  assert.equal(result.failed, 0);
  assert.deepEqual(metaRequests, [{ url: "https://api.meta.ai/v1/responses", model: "sample-meta-model" }]);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].ai_model, "meta-direct/sample-meta-model");
  assert.equal(inserted[0].predicted_category, "Wall");
});
