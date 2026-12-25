import assert from "node:assert/strict";
import test from "node:test";
import { addNamedCharacters } from "./ai-tagging-shared.js";
import type { DB } from "../supabase.js";
import { linkLateJoinCharacters } from "./late-join-characters.js";
import { GROUP_SHOT_CHARACTER_ID, finishTagResult } from "./tag-finish.js";

const LICENSOR = "44444444-4444-4444-8444-444444444444", OTHER = "55555555-5555-4555-8555-555555555555";
const hero = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
type Row = Record<string, any>;

/** In-memory tables that apply the filters the code sends. */
function fakeDb(tables: Record<string, Row[]>) {
  const writes: Row[] = [];
  const from = (table: string) => {
    let result = [...(tables[table] ?? [])];
    const keep = (test: (row: Row) => boolean) => { result = result.filter(test); return query; };
    const filter = (column: string, matches: (value: any) => boolean) => {
      if (!column.startsWith("asset_tags.")) return keep(row => matches(row[column]));
      return keep(row => tables.asset_tags.some(tag => tag.asset_id === row.id && matches(tag[column.split(".")[1]])));
    };
    let limit = Infinity;
    const query: any = {
      select: () => query,
      eq: (c: string, v: unknown) => filter(c, value => value === v),
      in: (c: string, v: unknown[]) => keep(row => v.includes(row[c])),
      not: (c: string) => keep(row => row[c] !== null),
      gt: (c: string, v: string) => keep(row => row[c] > v),
      contains: (c: string, v: string) => filter(c, value => (JSON.parse(v) as string[]).every(item => value.includes(item))),
      ilike: (c: string, v: string) => keep(row => new RegExp(`^${v.replace(/%/g, ".*")}$`, "i").test(row[c])),
      order: (c: string) => { result.sort((a, b) => String(a[c]).localeCompare(String(b[c]))); return query; },
      limit: (n: number) => { limit = n; return query; },
      maybeSingle: async () => ({ data: result[0] ?? null, error: null }),
      upsert: async (rows: Row[]) => { writes.push(...rows); return { data: null, error: null }; },
      then: (done: (v: unknown) => unknown) => Promise.resolve({ data: result.slice(0, limit), error: null }).then(done),
    };
    return query;
  };
  return { client: { from, schema: () => ({ from }) } as unknown as DB, writes };
}

const file = (id: string, over: Row = {}): Row => ({ id, sku: null, style_group_id: "licensed", licensor_id: null, property_id: null, is_deleted: false, ai_tagged_at: "2026-12-26T01:00:00Z", style_group_changed_at: "2026-12-26T02:00:00.5Z", ...over });
const named = (asset_id: string, tag: string, over: Row = {}): Row => ({ asset_id, tag, source: "ai", status: "active", category: "visible_content", evidence: ["named character", "position 1", "awaiting character license"], ...over });
const base = () => ({
  style_groups: [{ id: "licensed", sku: "X", licensor_id: LICENSOR, property_id: null, is_licensed: true }, { id: "none", sku: "Y", licensor_id: null, property_id: null, is_licensed: null }, { id: "generic", sku: "Z", licensor_id: LICENSOR, property_id: null, is_licensed: false }],
  character: [
    ...[1, 2, 3, 4].map(n => ({ id: hero(n), name: `Hero ${n}`, status: "active", licensor_id: LICENSOR })),
    { id: hero(9), name: "Rival", status: "active", licensor_id: OTHER },
    { id: GROUP_SHOT_CHARACTER_ID, name: "Group Shot", status: "active", licensor_id: null },
  ],
  character_alias: [] as Row[],
  asset_characters: [] as Row[],
});
async function run(assets: Row[], asset_tags: Row[], over: Row = {}) {
  const fake = fakeDb({ ...base(), assets, asset_tags, ...over });
  const linked = await linkLateJoinCharacters(fake.client);
  return { linked, writes: fake.writes };
}

test("a file tagged before it joined gets the links its product's licensor allows, and only those", async () => {
  const r = await run([file("a"), file("b")], [named("a", "hero 1"), named("a", "somebody else"), named("b", "rival"), named("b", "unknown")]);
  assert.deepEqual(r, { linked: 1, writes: [{ asset_id: "a", character_id: hero(1) }] });
});

test("no link without a licensed product, or from an ordinary, rejected or older tag", async () => {
  const r = await run([
    file("no-licensor", { style_group_id: "none" }), file("generic", { style_group_id: "generic" }), file("no-product", { style_group_id: null }),
    file("untagged", { ai_tagged_at: null }), file("deleted", { is_deleted: true }),
    file("ordinary"), file("rejected"), file("before-2347"),
  ], [
    ...["no-licensor", "generic", "no-product", "untagged", "deleted"].map(id => named(id, "hero 1")),
    named("ordinary", "hero 1", { evidence: ["seen on the front"] }), named("rejected", "hero 1", { status: "rejected" }), named("before-2347", "hero 1", { evidence: ["named character"] }),
  ]);
  assert.deepEqual(r, { linked: 0, writes: [] });
});

test("a file that already has a link is left alone", async () => {
  const r = await run([file("a")], [named("a", "hero 1")], { asset_characters: [{ asset_id: "a", character_id: hero(2) }] });
  assert.deepEqual(r, { linked: 0, writes: [] });
});

test("more than three characters become the most prominent one and Group Shot, as in tagging", async () => {
  const tags = [4, 1, 3, 2].map((n, index) => named("a", `hero ${n}`, { evidence: ["named character", `position ${index + 1}`, "awaiting character license"] })).reverse();
  const r = await run([file("a")], tags);
  assert.deepEqual(r.writes.map(row => row.character_id), [hero(4), GROUP_SHOT_CHARACTER_ID]);
});

test("every page is read", async () => {
  const files = Array.from({ length: 201 }, (_, i) => file(String(i).padStart(3, "0")));
  const tags = files.map(f => named(f.id, f.id === "200" ? "hero 1" : "rival"));
  assert.equal((await run(files, tags)).linked, 1);
});

test("a rename or category edit cannot authorize an ordinary positioned name", async () => {
  const r = await run([file("a")], [named("a", "hero 1", { evidence: ["named character", "position 1"] })]);
  assert.equal(r.linked, 0);
});

test("a product gaining licensing after tagging needs no file change", async () => {
  const asset = file("a", { style_group_id: "none", style_group_changed_at: "2026-12-01T00:00:00Z" });
  const tables = base();
  let deferCharacters = false;
  const ids = await addNamedCharacters(fakeDb(tables).client, asset as any, [], ["Hero 1"], () => { deferCharacters = true; });
  const result = finishTagResult({
    tagData: { character_names: ["Hero 1"], asset_tags: [] }, characterIds: ids, characterNames: new Map(),
    filename: null, licensed: false, deferCharacters,
  });
  const tags = (result.tagData.asset_tags as Row[]).map(tag => named("a", tag.tag, tag));
  assert.equal((await run([asset], tags, tables)).linked, 0);
  Object.assign(tables.style_groups[1], { licensor_id: LICENSOR, is_licensed: true });
  assert.equal((await run([asset], tags, tables)).linked, 1);
});

test("tagging marks every named character, also one the model wrote as a tag itself", () => {
  const r = finishTagResult({
    tagData: { ai_description: "x", character_names: ["Hero 2", "Hero 1", "hero 2", "Group Shot"], asset_tags: [{ tag: "Hero 1", category: "other", confidence: 0.9, evidence: ["front panel", "awaiting character license"] }, { tag: "star", category: "visible_content", confidence: 1, evidence: ["sky"] }] },
    characterIds: [], characterNames: new Map(), filename: null, licensed: false,
  });
  assert.deepEqual(r.tagData.asset_tags, [
    { tag: "hero 1", category: "other", confidence: 0.9, evidence: ["front panel", "named character", "position 2"] },
    { tag: "star", category: "visible_content", confidence: 1, evidence: ["sky"] },
    { tag: "hero 2", category: "visible_content", confidence: 1, evidence: ["named character", "position 1"] },
  ]);
});
