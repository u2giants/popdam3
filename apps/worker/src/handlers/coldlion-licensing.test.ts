import assert from "node:assert/strict";
import test from "node:test";
import type { OpState } from "../types.js";
import {
  catchUpFileSearchNames, followColdlion, maybeFollowColdlion, refreshFileSearchNames, type FileSearchNames, type ProductNames, type SearchNameStore,
} from "./coldlion-licensing.js";
import { handleReprocessMetadata } from "./metadata-reprocess.js";

test("compares every page of products and adds up what changed", async () => {
  const seen: OpState[] = [];
  const result = await followColdlion(async (op) => {
    seen.push(op);
    return seen.length === 1
      ? { ok: true, done: false, nextOffset: "a", checked: 100, updated: 2, files_updated: 9 }
      : { ok: true, done: true, checked: 3, updated: 1, files_updated: 1 };
  });
  assert.deepEqual(result, { checked: 103, updated: 3, files: 10 });
  assert.deepEqual(seen.map((op) => op.cursor), [undefined, "a"]);
  assert.deepEqual(seen[0].params, { mode: "follow-coldlion" });
  await assert.rejects(followColdlion(async () => ({ ok: false, done: false, error: "boom" })), /boom/);
  await assert.rejects(followColdlion(async () => ({ ok: true, done: false, nextOffset: null })), /did not advance/);
});

test("the admin API gets the mode and cursor, and its file count comes back", async () => {
  let body: Record<string, unknown> = {};
  const fetchImpl = (async (_url: unknown, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ ok: true, done: true, total: 4, updated: 1, files_updated: 7 }));
  }) as typeof fetch;
  const result = await handleReprocessMetadata({ status: "running", cursor: "id-1", params: { mode: "follow-coldlion" } }, fetchImpl, "k");
  assert.equal(body.mode, "follow-coldlion");
  assert.equal(body.after_id, "id-1");
  assert.equal(result.files_updated, 7);
});

function fakeStore(products: ProductNames[], files: FileSearchNames[]) {
  const refreshed: string[][] = [];
  const asked: string[] = [];
  const store: SearchNameStore = {
    changedProducts: async (since, after, limit) => {
      asked.push(since);
      return products.filter((p) => p.style_group_changed_at! > since && (!after || p.id > after)).slice(0, limit);
    },
    fileRecords: async (ids) => files.filter((f) => ids.includes(f.style_group_id!)),
    refresh: async (ids) => { refreshed.push(ids); },
  };
  return { store, refreshed, asked };
}
const product = (id: string, property_name: string, style_group_changed_at = "2026-12-25T00:00:00.000Z"): ProductNames =>
  ({ id, licensor_name: "Disney", property_name, style_group_changed_at });
const file = (entity_id: string, style_group_id: string, property_name: string | null): FileSearchNames =>
  ({ entity_id, style_group_id, licensor_name: "Disney", property_name });

test("refreshes only files whose stored names differ from a recently changed product", async () => {
  const { store, refreshed } = fakeStore(
    [product("p1", "Mickey Group"), product("p2", "Old", "2026-01-01T00:00:00.000Z")],
    [file("f1", "p1", "Mickey Mouse"), file("f2", "p1", "Mickey Group"), file("f3", "p1", null), file("f4", "p2", "Older")],
  );
  assert.deepEqual(await refreshFileSearchNames("2026-12-20T00:00:00.000Z", store), { products: 1, files: 2 });
  assert.deepEqual(refreshed, [["f1", "f3"]]);
});

test("covers every product of a large rename in small batches", async () => {
  const products = Array.from({ length: 501 }, (_, i) => product(`p${String(i).padStart(4, "0")}`, "New"));
  const { store, refreshed } = fakeStore(products, products.flatMap((p) => [0, 1, 2].map((n) => file(`${p.id}-${n}`, p.id, "Old"))));
  assert.deepEqual(await refreshFileSearchNames("2026-12-20T00:00:00.000Z", store), { products: 501, files: 1503 });
  assert.equal(refreshed.flat().length, 1503);
  assert.ok(refreshed.every((ids) => ids.length <= 20));
});

test("a failed look is repeated from the same time, a complete one moves forward", async () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const { store, asked } = fakeStore([product("p1", "New")], [file("f1", "p1", "Old")]);
  await assert.rejects(catchUpFileSearchNames({ ...store, refresh: async () => { throw new Error("down"); } }, now), /down/);
  await catchUpFileSearchNames(store, now);
  await catchUpFileSearchNames(store, now + 900_000);
  assert.deepEqual(asked, ["2026-12-18T12:00:00.000Z", "2026-12-18T12:00:00.000Z", "2026-12-25T11:50:00.000Z"]);
});

test("does not start between 12:00 and 2:30 AM in New York, and starts right after", async () => {
  let runs = 0;
  const run = async () => { runs++; };
  assert.equal(maybeFollowColdlion(run, Date.parse("2026-12-26T05:00:00Z")), false);
  assert.equal(maybeFollowColdlion(run, Date.parse("2026-12-26T07:29:00Z")), false);
  assert.equal(maybeFollowColdlion(run, Date.parse("2026-12-26T07:30:00Z")), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(runs, 1);
});
