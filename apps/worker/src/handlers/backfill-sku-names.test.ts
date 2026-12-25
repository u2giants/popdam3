import assert from "node:assert/strict";
import test from "node:test";
import type { DB } from "../supabase.js";
import type { OpState } from "../types.js";
import { handleBackfillSkuNames } from "./backfill-sku-names.js";

type Row = Record<string, any>;
type Tables = Record<string, Row[]>;

/** Applies the same filters the handler sends, so a missing guard shows as a changed row. */
function fakeClient(tables: Tables, fail: (table: string, kind: "read" | "save") => string | undefined = () => undefined) {
  const saves: Array<{ table: string; id: string; patch: Row }> = [];
  const from = (table: string) => {
    const tests: Array<(row: Row) => boolean> = [];
    let patch: Row | null = null;
    let max = Infinity;
    let single = false;
    const q: any = {
      select: () => q,
      update: (p: Row) => { patch = p; return q; },
      eq: (c: string, v: unknown) => { tests.push(r => r[c] === v); return q; },
      not: (c: string, _op: string, v: unknown) => { tests.push(r => r[c] !== v); return q; },
      in: (c: string, v: unknown[]) => { tests.push(r => v.includes(r[c])); return q; },
      gt: (c: string, v: string) => { tests.push(r => r[c] > v); return q; },
      order: () => q,
      limit: (n: number) => { max = n; return q; },
      maybeSingle: () => { single = true; return q; },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
        const message = fail(table, patch ? "save" : "read");
        if (message) return Promise.resolve({ data: null, error: { code: "57014", message } }).then(resolve, reject);
        const rows = (tables[table] ?? []).filter(r => tests.every(ok => ok(r))).sort((a, b) => a.id < b.id ? -1 : 1).slice(0, max);
        if (patch) for (const row of rows) { Object.assign(row, patch); saves.push({ table, id: row.id, patch }); }
        return Promise.resolve({ data: single ? rows[0] ?? null : structuredClone(rows), error: null }).then(resolve, reject);
      },
    };
    return q;
  };
  return { client: { from, schema: () => ({ from }) } as unknown as DB, saves };
}

const ref = (kind: "licensor" | "property", division: string, code: string, entity: string): Row => ({
  id: `${kind}-${division}-${code}`, entity_table: kind, source_system: "coldlion", source_table: "merchGroupDetails",
  source_id: `EDGEHOME/${division}/${kind === "licensor" ? "05" : "06"}/${code}`, entity_id: entity,
});

// Invented names only: this repository is public.
const lists = (): Tables => ({
  taxonomy_source_ref: [
    ref("licensor", "CW001", "AC", "lic-acme"),
    ref("licensor", "CW001", "OL", "lic-acme"), // an old code that now belongs to another Licensor
    ref("property", "CW001", "RK", "prop-other"), // the map names another Licensor's Property
  ],
  licensor: [
    { id: "lic-acme", code: "AC", name: "ACME STUDIOS", status: "active" },
    { id: "lic-old", code: "OL", name: "OLD BRAND", status: "inactive" },
    { id: "lic-gone", code: "GN", name: "GONE BRAND", status: "inactive" },
    { id: "lic-plain", code: "PL", name: "PLAIN PICTURES", status: "active" },
  ],
  property: [
    { id: "prop-robot", licensor_id: "lic-acme", code: "RB", name: "Robot Tales" },
    { id: "prop-rocket", licensor_id: "lic-acme", code: "RK", name: "Rocket Club" },
    { id: "prop-other", licensor_id: "lic-plain", code: "RK", name: "Rook Stories" },
    { id: "prop-dup1", licensor_id: "lic-acme", code: "DU", name: "Double One" },
    { id: "prop-dup2", licensor_id: "lic-acme", code: "DU", name: "Double Two" },
  ],
});

const record = (id: string, more: Row = {}): Row => ({
  id, is_deleted: false, sku: "TEST", division_code: "CW001", style_group_id: null,
  licensor_code: "AC", licensor_name: "ACME STUDIOS", property_code: "RB", property_name: "Robot Tales", ...more,
});
const run = (client: DB, cursor: OpState["cursor"] = 0) => handleBackfillSkuNames({ status: "running", cursor } as OpState, client);

test("a name equal to its code is filled on the file and its Style Group", async () => {
  const tables = { ...lists(),
    assets: [record("a1", { style_group_id: "g1", licensor_name: "AC", property_name: "RB" })],
    style_groups: [record("g1", { licensor_name: "AC", property_name: "RB" })] };
  const result = await run(fakeClient(tables).client);
  assert.deepEqual(result, { ok: true, done: true, assets_checked: 1, assets_updated: 1, groups_updated: 1, nextOffset: "a1" });
  for (const row of [tables.assets[0], tables.style_groups[0]]) {
    assert.equal(row.licensor_name, "ACME STUDIOS");
    assert.equal(row.property_name, "Robot Tales");
    assert.equal(row.licensor_code, "AC");
    assert.equal(row.property_code, "RB");
  }
});

test("a real name is never changed, on the file or on the group", async () => {
  const tables = { ...lists(),
    assets: [
      record("a1", { licensor_name: "Acme (hand-corrected)", property_name: "Robots" }),
      record("a2", { style_group_id: "g1", licensor_name: "AC" }),
    ],
    style_groups: [record("g1", { licensor_name: "Acme group name" })] };
  const { client, saves } = fakeClient(tables);
  const result = await run(client);
  assert.deepEqual(saves, [{ table: "assets", id: "a2", patch: { licensor_name: "ACME STUDIOS" } }]);
  assert.equal(result.groups_updated, 0);
});

test("a group filed under another code keeps its name", async () => {
  const tables = { ...lists(),
    assets: [record("a1", { style_group_id: "g1", licensor_name: "AC" })],
    style_groups: [record("g1", { licensor_code: "PL", licensor_name: "PL" })] };
  await run(fakeClient(tables).client);
  assert.equal(tables.style_groups[0].licensor_name, "PL");
});

test("an unknown code, a retired Licensor and a duplicated Property code are left alone", async () => {
  const tables = { ...lists(), style_groups: [], assets: [
    record("a1", { licensor_code: "XX", licensor_name: "XX" }),
    record("a2", { licensor_code: "GN", licensor_name: "GN" }),
    record("a3", { property_code: "DU", property_name: "DU" }),
    record("a4", { property_code: "NO", property_name: "NO" }),
  ] };
  const { client, saves } = fakeClient(tables);
  assert.equal((await run(client)).assets_updated, 0);
  assert.deepEqual(saves, []);
});

test("the source map decides before the code itself, and a code without a map entry still resolves", async () => {
  const tables = { ...lists(), style_groups: [], assets: [
    record("a1", { licensor_code: "OL", licensor_name: "OL" }),
    record("a2", { licensor_code: "PL", licensor_name: "PL" }),
  ] };
  await run(fakeClient(tables).client);
  assert.deepEqual(tables.assets.map(a => a.licensor_name), ["ACME STUDIOS", "PLAIN PICTURES"]);
});

test("a Property is only taken from the file's own Licensor", async () => {
  const tables = { ...lists(), style_groups: [], assets: [record("a1", { property_code: "RK", property_name: "RK" })] };
  await run(fakeClient(tables).client);
  assert.equal(tables.assets[0].property_name, "Rocket Club");
});

test("deleted files, files without a SKU and generic divisions are not touched", async () => {
  const code = { licensor_name: "AC" };
  const tables = { ...lists(), style_groups: [], assets: [
    record("a1", { ...code, is_deleted: true }), record("a2", { ...code, sku: null }),
    record("a3", { ...code, division_code: "EH001" }), record("a4", { ...code, division_code: null }),
  ] };
  const { client, saves } = fakeClient(tables);
  assert.equal((await run(client)).assets_checked, 0);
  assert.deepEqual(saves, []);
});

test("it walks every file by id, 500 at a time, without a 10,000 stop", async () => {
  const total = 10_501;
  const tables = { ...lists(), style_groups: [],
    assets: Array.from({ length: total }, (_, i) => record(`a${String(i).padStart(6, "0")}`)) };
  tables.assets[total - 1].licensor_name = "AC";
  const { client } = fakeClient(tables);
  let cursor: OpState["cursor"] = 0;
  let checked = 0;
  let pages = 0;
  for (;;) {
    const result = await run(client, cursor);
    checked += Number(result.assets_checked);
    pages += 1;
    if (result.done) break;
    cursor = result.nextOffset as string;
  }
  assert.equal(checked, total);
  assert.equal(pages, 22);
  assert.equal(tables.assets[total - 1].licensor_name, "ACME STUDIOS");
});

for (const failing of ["assets", "style_groups"]) {
  test(`a failed save on ${failing} is reported, and the retry finishes the work`, async () => {
    const tables = { ...lists(),
      assets: [record("a1", { style_group_id: "g1", licensor_name: "AC" })],
      style_groups: [record("g1", { licensor_name: "AC" })] };
    let broken = true;
    const { client } = fakeClient(tables, (table, kind) => broken && kind === "save" && table === failing ? "canceling statement" : undefined);
    const first = await run(client);
    assert.equal(first.ok, false);
    assert.equal(first.done, false);
    assert.match(first.error!, /Could not save the (file|group) \(database error 57014/);
    assert.equal(first.assets_checked, 0);
    broken = false;
    const second = await run(client);
    assert.equal(second.ok, true);
    assert.equal(Number(first.assets_updated) + Number(second.assets_updated), 1);
    assert.equal(Number(first.groups_updated) + Number(second.groups_updated), 1);
    assert.equal(tables.style_groups[0].licensor_name, "ACME STUDIOS");
  });
}

for (const table of ["assets", "taxonomy_source_ref", "licensor"]) {
  test(`a failed read of ${table} is reported and saves nothing`, async () => {
    const tables = { ...lists(), style_groups: [], assets: [record("a1", { licensor_code: "PL", licensor_name: "PL" })] };
    const { client, saves } = fakeClient(tables, (name, kind) => kind === "read" && name === table ? "canceling statement" : undefined);
    const result = await run(client);
    assert.equal(result.ok, false);
    assert.match(result.error!, /Could not read/);
    assert.deepEqual(saves, []);
  });
}

test("a second run changes nothing", async () => {
  const tables = { ...lists(),
    assets: [record("a1", { style_group_id: "g1", licensor_name: "AC", property_name: "RB" })],
    style_groups: [record("g1", { licensor_name: "AC" })] };
  const { client, saves } = fakeClient(tables);
  await run(client);
  saves.length = 0;
  const again = await run(client);
  assert.deepEqual(saves, []);
  assert.equal(again.assets_checked, 1);
  assert.equal(again.assets_updated, 0);
});
