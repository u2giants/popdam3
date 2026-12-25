import assert from "node:assert/strict";
import test from "node:test";
import { canonicalItemIdMap } from "./canonical-erp-items.js";
import { asJson, orNull, storedObject, storedOperations } from "./db-values.js";
import type { DB } from "./supabase.js";

test("stored jobs are read by name, and anything else reads as no jobs", () => {
  const jobs = { "erp-classify": { status: "running" } };
  assert.equal(storedOperations(jobs), jobs);
  for (const other of [null, undefined, "running", 3, true, [jobs]]) assert.deepEqual(storedOperations(other), {});
});

test("a stored object is returned as it is, and anything else as null", () => {
  const answer = { _popdam_pending: true };
  assert.equal(storedObject(answer), answer);
  for (const other of [null, undefined, "", 0, [answer]]) assert.equal(storedObject(other), null);
});

test("values on their way to the database are not changed", () => {
  const state = { status: "running", error: undefined };
  assert.equal(asJson(state), state);
  assert.equal(orNull<string>(null), null);
  assert.equal(orNull(""), "");
});

test("a row of the item list without an ID or number identifies no item", async () => {
  const row = { item_id: "item-1", source_system: "coldlion", item_number: "A1", division_code: null };
  const query = {
    select: () => query, eq: () => query,
    in: async () => ({ data: [row, { ...row, item_id: null, item_number: "A2" }, { ...row, item_number: null }], error: null }),
  };
  const client = { schema: () => ({ from: () => query }) } as unknown as DB;
  const ids = await canonicalItemIdMap(client, [{ source_id: "A1" }, { source_id: null }]);
  assert.deepEqual([...ids.values()], ["item-1"]);
});

test("the build refuses a column that is not in the database", () => {
  // Compiled, never called. If the client loses its database description, the
  // expected error disappears and the build stops here.
  const misspelled = (client: DB) => client
    .from("assets")
    // @ts-expect-error this column does not exist
    .update({ status_misspelled: "tagged" });
  assert.equal(typeof misspelled, "function");
});
