import assert from "node:assert/strict";
import test from "node:test";
import type { DB } from "../supabase.js";
import { LATE_JOIN_LINKS_START, lateJoinSince, linkLateJoinCharacters } from "./late-join-characters.js";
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
    const query: any = {
      select: () => query,
      eq: (c: string, v: unknown) => keep(row => row[c] === v),
      in: (c: string, v: unknown[]) => keep(row => v.includes(row[c])),
      not: (c: string) => keep(row => row[c] !== null),
      gt: (c: string, v: string) => keep(row => Date.parse(row[c]) > Date.parse(v)),
      contains: (c: string, v: string) => keep(row => (JSON.parse(v) as string[]).every(item => row[c].includes(item))),
      ilike: (c: string, v: string) => keep(row => new RegExp(`^${v.replace(/%/g, ".*")}$`, "i").test(row[c])),
      order: (c: string) => { result.sort((a, b) => String(a[c]).localeCompare(String(b[c]))); return query; },
      limit: (n: number) => { result = result.slice(0, n); return query; },
      maybeSingle: async () => ({ data: result[0] ?? null, error: null }),
      upsert: async (rows: Row[]) => { writes.push(...rows); return { data: null, error: null }; },
      then: (done: (v: unknown) => unknown) => Promise.resolve({ data: result, error: null }).then(done),
    };
    return query;
  };
  return { client: { from, schema: () => ({ from }) } as unknown as DB, writes };
}

const file = (id: string, over: Row = {}): Row => ({ id, sku: null, style_group_id: "licensed", licensor_id: null, property_id: null, is_deleted: false, ai_tagged_at: "2026-12-26T01:00:00Z", style_group_changed_at: "2026-12-26T02:00:00.5Z", ...over });
const named = (asset_id: string, tag: string, over: Row = {}): Row => ({ asset_id, tag, source: "ai", status: "active", category: "visible_content", evidence: ["named character"], ...over });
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
const since = "2026-12-26T00:00:00Z";
async function run(assets: Row[], asset_tags: Row[], over: Row = {}) {
  const fake = fakeDb({ ...base(), assets, asset_tags, ...over });
  const linked = await linkLateJoinCharacters(fake.client, since);
  return { linked, writes: fake.writes };
}

test("a file tagged before it joined gets the links its product's licensor allows, and only those", async () => {
  const r = await run([file("a"), file("b")], [named("a", "hero 1"), named("a", "somebody else"), named("b", "rival"), named("b", "unknown")]);
  assert.deepEqual(r, { linked: 1, writes: [{ asset_id: "a", character_id: hero(1) }] });
});

test("no link without a licensed product, after a later tagging, or from an ordinary or rejected tag", async () => {
  const r = await run([
    file("no-licensor", { style_group_id: "none" }), file("generic", { style_group_id: "generic" }), file("no-product", { style_group_id: null }),
    file("tagged-after", { ai_tagged_at: "2026-12-26T03:00:00Z" }), file("untagged", { ai_tagged_at: null }), file("deleted", { is_deleted: true }),
    file("old", { style_group_changed_at: "2026-12-25T23:00:00Z", ai_tagged_at: "2026-12-01T00:00:00Z" }), file("ordinary"), file("rejected"),
  ], [
    ...["no-licensor", "generic", "no-product", "tagged-after", "untagged", "deleted", "old"].map(id => named(id, "hero 1")),
    named("ordinary", "hero 1", { evidence: ["seen on the front"] }), named("rejected", "hero 1", { status: "rejected" }),
  ]);
  assert.deepEqual(r, { linked: 0, writes: [] });
});

test("a file that already has a link is left alone", async () => {
  const r = await run([file("a")], [named("a", "hero 1")], { asset_characters: [{ asset_id: "a", character_id: hero(2) }] });
  assert.deepEqual(r, { linked: 0, writes: [] });
});

test("more than three characters become the most prominent one and Group Shot, as in tagging", async () => {
  const tags = [4, 1, 3, 2].map((n, index) => named("a", `hero ${n}`, { evidence: ["named character", `position ${index + 1}`] })).reverse();
  const r = await run([file("a")], tags);
  assert.deepEqual(r.writes.map(row => row.character_id), [hero(4), GROUP_SHOT_CHARACTER_ID]);
});

test("every page is read", async () => {
  const files = Array.from({ length: 201 }, (_, i) => file(`f${i}`, { style_group_changed_at: `2026-12-26T02:00:${String(Math.floor(i / 10)).padStart(2, "0")}.${i % 10}Z` }));
  assert.equal((await run(files, [named("f200", "hero 1")])).linked, 1);
});

test("the lower bound is the last rebuild, a week without one, and never before the start date", () => {
  assert.equal(lateJoinSince("2027-01-05T06:00:00Z"), "2027-01-05T06:00:00.000Z");
  assert.equal(lateJoinSince(null, Date.parse("2027-01-20T06:00:00Z")), "2027-01-12T06:00:00.000Z");
  assert.equal(Date.parse(lateJoinSince("2026-12-01T00:00:00Z")), Date.parse(LATE_JOIN_LINKS_START));
});

test("tagging marks every named character, also one the model wrote as a tag itself", () => {
  const r = finishTagResult({
    tagData: { ai_description: "x", character_names: ["Hero 2", "Hero 1", "hero 2", "Group Shot"], asset_tags: [{ tag: "Hero 1", category: "other", confidence: 0.9, evidence: ["front panel"] }, { tag: "star", category: "visible_content", confidence: 1, evidence: ["sky"] }] },
    characterIds: [], characterNames: new Map(), filename: null, licensed: false,
  });
  assert.deepEqual(r.tagData.asset_tags, [
    { tag: "hero 1", category: "other", confidence: 0.9, evidence: ["front panel", "named character", "position 2"] },
    { tag: "star", category: "visible_content", confidence: 1, evidence: ["sky"] },
    { tag: "hero 2", category: "visible_content", confidence: 1, evidence: ["named character", "position 1"] },
  ]);
});
