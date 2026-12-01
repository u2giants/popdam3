import assert from "node:assert/strict";
import { test } from "node:test";
process.env.ANTHROPIC_API_KEY = "test";
const { handleRichPdfExtract, PENDING_BATCH_KEY } = await import("./rich-pdf.js");

test("applying a saved PDF batch writes current item details and skips deleted and missing assets", async (t) => {
  const batchId = "batch-test";
  const resultUrl = "https://api.anthropic.com/test-results";
  const activeIds = ["moved", "unassigned", "direct"];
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
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const body = () => JSON.parse(init?.body as string) as Record<string, unknown>;
    switch (url.pathname) {
      case "/rest/v1/admin_config":
        if (init?.method === "POST") {
          pendingUpdates.push(body());
          return Response.json({});
        }
        return Response.json([{
          value: { batch_id: batchId, submitted_at: "2026-11-27T12:00:00Z", cursor_after: 15, items: staleItems },
        }]);
      case "/v1/messages/batches/batch-test":
        return Response.json({ id: batchId, processing_status: "ended", results_url: resultUrl });
      case "/test-results":
        return new Response(["moved", "unassigned", "deleted"].map((custom_id) =>
          JSON.stringify({ custom_id, result: { type: "succeeded", message } }),
        ).join("\n") + "\n");
      case "/rest/v1/assets":
        assert.equal(url.searchParams.get("id"), "in.(moved,unassigned,direct,deleted,missing)");
        return Response.json([
          { id: "moved", sku: "new-sku", style_group_id: "new-group", is_deleted: false },
          { id: "unassigned", sku: null, style_group_id: null, is_deleted: false },
          { id: "direct", sku: "direct-sku", style_group_id: "direct-group", is_deleted: false },
          { id: "deleted", sku: "deleted-sku", style_group_id: "deleted-group", is_deleted: true },
        ]);
      case "/rest/v1/pdf_text_samples":
        assert.equal(url.searchParams.get("asset_id"), "in.(direct)");
        return Response.json([{ asset_id: "direct", filename: "tech pack.pdf", extracted_text: "Sample text" }]);
      case "/v1/messages":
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

  const result = await handleRichPdfExtract({ status: "running" });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.nextOffset, 15);
  assert.equal(result.processed, 3);
  assert.deepEqual(saved.map(({ p_asset_id, p_sku, p_style_group_id }) => [p_asset_id, p_sku, p_style_group_id]), [
    ["moved", "new-sku", "new-group"],
    ["unassigned", null, null],
    ["direct", "direct-sku", "direct-group"],
  ]);
  assert.deepEqual(rolledUp.sort(), ["direct-group", "direct-group", "new-group", "new-group"]);
  assert.equal(pendingUpdates[0]?.key, PENDING_BATCH_KEY);
  assert.deepEqual(pendingUpdates[0]?.value, {});
});
