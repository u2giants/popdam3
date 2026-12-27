import assert from "node:assert/strict";
import test from "node:test";
import {
  catchUpFileSearchNames, refreshFileSearchNames, type FileSearchNames, type ProductNames, type SearchNameStore,
} from "./coldlion-licensing.js";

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
