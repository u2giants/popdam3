import { setModelRoutesForTests } from "../ai-endpoint-route.js";
setModelRoutesForTests([]);
import assert from "node:assert/strict";
import { test } from "node:test";
const { setCentralModelsForTests, setSharedPopdamKeysForTests } = await import("../shared-ai-config.js");
// Provider keys come only from the central store; serve a fixture in its place.
setSharedPopdamKeysForTests({ anthropic: "test", straitly: "test-straitly" });
setCentralModelsForTests({ rich_pdf_extraction: { primary: "anthropic/claude-haiku-4-5" } });
const { setModelPoolForTests } = await import("../model-pool.js");
const { handleRichPdfExtract, PENDING_BATCH_KEY } = await import("./rich-pdf.js");

test("an overdue PDF batch checkpoints unfinished work and uses current asset details at each tick", async (t) => {
  const batchId = "batch-test";
  const resultUrl = "https://api.anthropic.com/test-results";
  const directIds = Array.from({ length: 8 }, (_, i) => `direct-${i + 1}`);
  const activeIds = ["moved", "unassigned", ...directIds];
  const inactiveIds = ["deleted", "missing"];
  const staleItems = [...activeIds, ...inactiveIds].map((asset_id) => ({
    asset_id,
    sku: "old-sku",
    style_group_id: "old-group",
    doc_kind: "tech_pack",
    hash: "saved-hash",
  }));
  const message = { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] };
  const saved: Array<Record<string, unknown>> = [];
  const rolledUp: unknown[] = [];
  const pendingUpdates: Array<Record<string, unknown>> = [];
  let pending: unknown = { batch_id: batchId, submitted_at: "2026-11-27T12:00:00Z", cursor_after: 15, items: staleItems };
  let reads = 0, providerStatusChecks = 0, cancellations = 0, resultDownloads = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const body = () => JSON.parse(init?.body as string) as Record<string, unknown>;
    if (url.pathname.includes("/messages/batches") || url.pathname === "/test-results") {
      assert.equal(url.hostname, "api.anthropic.com");
    }
    if (url.pathname === "/v1/messages") assert.equal(url.hostname, "api.anthropic.com");
    switch (url.pathname) {
      case "/rest/v1/admin_config":
        if (init?.method === "POST") {
          const update = body();
          pendingUpdates.push(update);
          pending = update.value;
          return Response.json({});
        }
        return Response.json([{ value: pending }]);
      case "/v1/messages/batches/batch-test":
        providerStatusChecks++;
        return Response.json({ id: batchId, processing_status: "in_progress", results_url: resultUrl });
      case "/v1/messages/batches/batch-test/cancel":
        cancellations++;
        return Response.json({ id: batchId, processing_status: "canceling" });
      case "/test-results":
        resultDownloads++;
        return new Response(["moved", "unassigned", "deleted"].map((custom_id) =>
          JSON.stringify({ custom_id, result: { type: "succeeded", message } }),
        ).join("\n") + "\n");
      case "/rest/v1/assets": {
        const ids = url.searchParams.get("id")?.slice(4, -1).split(",");
        return Response.json([
          { id: "moved", sku: "new-sku", style_group_id: "new-group", is_deleted: false },
          { id: "unassigned", sku: null, style_group_id: null, is_deleted: false },
          ...directIds.map((id) => ({
            id,
            sku: pendingUpdates.length > 0 ? "current-direct-sku" : "prior-direct-sku",
            style_group_id: "direct-group",
            is_deleted: id === "direct-8" && pendingUpdates.length > 0,
          })),
          { id: "deleted", sku: "deleted-sku", style_group_id: "deleted-group", is_deleted: true },
        ].filter(({ id }) => ids?.includes(id)));
      }
      case "/rest/v1/pdf_text_samples": {
        const ids = url.searchParams.get("asset_id")?.slice(4, -1).split(",");
        assert.deepEqual(ids, pendingUpdates.length === 1 ? directIds.slice(0, 6) : ["direct-7"]);
        return Response.json(ids?.map((asset_id) => ({ asset_id, filename: "tech pack.pdf", extracted_text: "Sample text" })));
      }
      case "/v1/messages":
        reads++;
        return Response.json(message);
      case "/rest/v1/rpc/upsert_pdf_rich_extraction":
        saved.push(body());
        return Response.json(null);
      case "/rest/v1/rpc/refresh_style_group_rich_metadata":
      case "/rest/v1/rpc/refresh_dam_search_style_group_document":
        rolledUp.push(body().p_style_group_id);
        return Response.json(null);
      default:
        throw new Error(`Unexpected request to ${url.pathname}`);
    }
  });

  const operation = { status: "running", cursor: 3 } as const;
  // Unticking every model must not strand results already paid for, only stop new reads.
  setModelPoolForTests({});
  t.after(() => setModelPoolForTests(null));
  const first = await handleRichPdfExtract(operation);
  assert.equal(first.ok, true, first.error);
  assert.equal(first.processed, 2);
  assert.equal(first.batch_waiting, 8);
  assert.equal(first.nextOffset, 3);
  assert.equal(first.yield_tick, true);
  assert.equal(reads, 0);
  const statusChecksAfterDownload = providerStatusChecks;
  assert.ok(statusChecksAfterDownload > 0);

  const refused = await handleRichPdfExtract(operation);
  assert.equal(refused.ok, false);
  assert.match(refused.error ?? "", /Model Pool/i);
  assert.equal(reads, 0);
  setModelPoolForTests(null);

  const second = await handleRichPdfExtract(operation);
  assert.equal(second.ok, true, second.error);
  assert.equal(second.processed, 6);
  assert.equal(second.batch_waiting, 2);
  assert.equal(second.nextOffset, 3);
  assert.equal(second.yield_tick, true);
  assert.equal(reads, 6);

  const final = await handleRichPdfExtract(operation);
  assert.equal(final.ok, true, final.error);
  assert.equal(final.processed, 1);
  assert.equal(final.batch_waiting, 0);
  assert.equal(final.nextOffset, 15);
  assert.equal(reads, 7);
  assert.equal(providerStatusChecks, statusChecksAfterDownload);
  assert.equal(cancellations, 1);
  assert.equal(resultDownloads, 1);
  assert.deepEqual(saved.map(({ p_asset_id, p_sku, p_style_group_id }) => [p_asset_id, p_sku, p_style_group_id]).sort(), [
    ["moved", "new-sku", "new-group"],
    ["unassigned", null, null],
    ...directIds.slice(0, 7).map((id) => [id, "current-direct-sku", "direct-group"]),
  ].sort());
  assert.deepEqual(rolledUp.sort(), ["direct-group", "direct-group", "direct-group", "direct-group", "new-group", "new-group"]);
  assert.ok(pendingUpdates.every((update) => update.key === PENDING_BATCH_KEY));
  assert.deepEqual(pendingUpdates[2]?.value, {});
});
