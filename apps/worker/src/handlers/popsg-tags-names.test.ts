// Issue 2206: every name is read, and looking names up gives the same tags as
// testing each one did. The comparison fixtures use made-up names and paths.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { DB } from "../supabase.js";
import * as tagger from "./popsg-tags.js";
import type { PopSGTagFile, TaxonomyEntry } from "./popsg-tags.js";

const { inferPopSGTags, normalizePopSGTag } = tagger;

function entry(facet: TaxonomyEntry["facet"], name: string, alias?: string): TaxonomyEntry {
  const normalized = normalizePopSGTag(name);
  return alias
    ? { name, normalized: normalizePopSGTag(alias), canonical: normalized, facet }
    : { name, normalized, facet };
}

const NAMES: TaxonomyEntry[] = [
  entry("licensor", "Quillmark Studios"), entry("licensor", "Orbit"), entry("licensor", "Zed & Co"),
  entry("property", "Moon Harbor"), entry("property", "Tib"), entry("property", "Lantern Kids"),
  entry("character", "Tib"), entry("character", "Tibby"), entry("character", "Captain Tib"),
  entry("character", "Captain Marrow"), entry("character", "Captain Tib Vell"), entry("character", "Marrow"),
  entry("character", "The Very Small Paper King"), entry("character", "Zoë"), entry("character", "Al"),
  entry("character", "!!!"), entry("character", "Rose"), entry("character", "Vell"), entry("character", "Orrin"),
  entry("character", "R2-X9"), entry("character", "Nightcap"), entry("character", "Night-Cap"),
  entry("character", "NIGHT CAP"), entry("character", "Unit 2031"), entry("character", "Bo Bo"),
  entry("licensor", "Quillmark Studios", "QMK"), entry("licensor", "Zed & Co", "ZC"),
  entry("property", "Moon Harbor", "Harbour of the Moon"),
];

const FOLDERS = [
  "Quillmark Studios/Moon Harbor/Captain Tib", "QMK/Moon Harbor/Guide 2031", "Orbit/Tib/Tibby",
  "Orbit/Tib/Tib and Tibby and Captain Marrow", "Inbound/Orbit/Captain Captain Tib", "Orbit/Harbour of the Moon/Marrow",
  "Zed & Co/Lantern Kids/The Very Small Paper King", "ZC/Lantern Kids/The Very Small Paper", "Orbit/x/Zoë",
  "Orbit/x/Zoe", "Orbit/x/Al", "Orbit/x/Rose Vell Patterns", "Orbit/x/Primrose", "Orbit/x/R2-X9 Icons",
  "Orbit/x/Nightcap", "Orbit/x/Night Cap", "Orbit/x/NightCap v2", "Orbit/x/Unit 2031 Holiday", "Orbit/x/Bo Bo Bo",
  "Orbit/x/Final/Approved/Captain", "____New/In Development/Tib", "Orbit/Moon Harbor/50 Captain Art/Tib/Red",
  "Quillmark Studios Orbit/Moon Harbor Tib/Marrow Captain", "Orbit/x/A Captain of Marrow", "", "Tib",
  `Orbit/x/${"Lantern Kids and ".repeat(20)}Captain Marrow`, "Orbit/x/Captain_Tib-Allover Print",
  "Orbit/x/07-04-31 Rose", "Orbit/x/design_Tibby obj0b01d6368146fa37",
];
const FILES = ["CaptainTib_Rose_v2.ai", "998123_QMK-tibby 2031.psd"];

const FIXTURES: PopSGTagFile[] = FOLDERS.flatMap((directory) => FILES.map((filename) => {
  const parts = directory.split("/");
  return {
    id: "00000000-0000-4000-8000-000000000001", root_label: "styleguides", directory_path: directory,
    relative_path: directory ? `${directory}/${filename}` : filename, filename, file_extension: null,
    licensor_name: parts[0] || null, property_folder: parts[1] ?? null, style_guide_folder: parts[2] ?? null,
    input_fingerprint: "fixture",
  };
}));

const RECORDED = new URL("./fixtures/popsg-tags-recorded.json", import.meta.url);

test("gives the tags recorded before names were looked up by first word", () => {
  // Recorded from the tagger at 8c6ff1a05, which tested every name in turn.
  const recorded = JSON.parse(readFileSync(RECORDED, "utf8")) as unknown[];
  assert.equal(recorded.length, 60);
  assert.equal(FIXTURES.length, 60);
  FIXTURES.forEach((file, index) => {
    assert.deepEqual(inferPopSGTags(file, NAMES), recorded[index], file.relative_path);
  });
});

test("a character named like an ordinary word is not tagged from a folder or file name", () => {
  const names = ["Star", "Holiday", "Red", "Tibby", "Star Captain"].map((name) => entry("character", name));
  const file = { ...FIXTURES[0], relative_path: "Orbit/Holiday/Star/Tibby Red/Star Captain/Star.ai", filename: "Star.ai" };
  const tags = inferPopSGTags(file, names);
  assert.deepEqual(tags.filter((tag) => tag.facet === "character").map((tag) => tag.tag), ["star captain", "tibby"]);
  assert.equal(tags.find((tag) => tag.tag === "holiday")?.facet, "occasion");
  assert.equal(tags.find((tag) => tag.tag === "red")?.facet, "color");
  // Licensors and properties are controlled lists and are not affected.
  assert.ok(inferPopSGTags(file, [entry("property", "Star")]).some((tag) => tag.facet === "property"));
});

test("an ordinary word that is a property name counts only as the whole name or the property field", () => {
  const names = [entry("property", "Friends: Show", "Friends"), entry("property", "Lantern Kids")];
  const properties = (relative_path: string, property_folder: string | null = null) =>
    [...new Set(inferPopSGTags({ ...FIXTURES[0], relative_path, property_folder, filename: "a.ai" }, names)
      .filter((tag) => tag.facet === "property").map((tag) => tag.tag))];
  assert.deepEqual(properties("Orbit/x/Tibby & Friends/a.ai"), []);
  assert.deepEqual(properties("Orbit/x/Friends/a.ai"), ["friends show"]);
  assert.deepEqual(properties("Orbit/x/y/a.ai", "Friends"), ["friends show"]);
  assert.deepEqual(properties("Orbit/x/Lantern Kids Art/a.ai"), ["lantern kids"]);
});

/** Answers like the live API: at most 1,000 rows, and no error when there are more. */
function standIn(characters: number, failFrom = Infinity, extra: string[] = [], heroRow = "OLD HERO ROW"): DB {
  const tables: Record<string, unknown[]> = {
    licensor: [
      { id: "l1", name: "Quillmark Studios", code: "QMK" }, { id: "l2", name: "Lanternworks", code: "WB" },
      { id: "l3", name: "HARRY POTTER", code: "HP" }, { id: "l4", name: heroRow, code: "DC" }, { id: "l5", name: "Nebula Agency", code: "NA" },
      { id: "l6", name: "Beagle Works", code: "PN" }, { id: "l7", name: "Number Games", code: "SB" },
    ],
    property: [{ id: "p1", name: "Moon Harbor", licensor_id: "l1" }, { id: "p2", name: "Villains", licensor_id: "l1" }],
    character: [...Array.from({ length: characters }, (_, i) => ({ id: String(i), name: `Person ${i}` })),
      ...extra.map((name, i) => ({ id: `x${i}`, name }))],
    licensor_alias: [{ id: "a1", alias: "Quill", licensor_id: "l1" }],
    property_alias: [{ id: "a2", alias: "Harbour", property_id: "p1" }],
  };
  const answer = async (input: unknown): Promise<Response> => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop() ?? "";
    assert.equal(url.searchParams.get("order"), "id.asc", `${table} is read in a fixed order`);
    const from = Number(url.searchParams.get("offset") ?? 0);
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 1000), 1000);
    if (table === "character" && from >= failFrom) {
      return Response.json({ message: "page failed" }, { status: 400 });
    }
    return Response.json(tables[table].slice(from, from + limit));
  };
  return createClient("http://localhost", "test", {
    auth: { persistSession: false },
    global: { fetch: answer as typeof fetch },
  });
}

for (const count of [999, 1000, 2000, 2500]) {
  test(`reads all ${count} character names`, async () => {
    const { entries } = await tagger.readPopSGTaxonomy(standIn(count));
    assert.equal(entries.filter((item) => item.facet === "character" && !item.ownerOnly).length, count);
    assert.deepEqual(entries.slice(-3).map((item) => item.normalized), ["sb", "quill", "harbour"]);
  });
}

test("the two old licensor rows are properties of licensor WB, never licensors", async () => {
  // Owner ruling 6.34, popcre/shared-db docs/owner-rulings-part-4.md.
  const index = await tagger.readPopSGTaxonomy(standIn(2, Infinity, ["Harry Potter", "Old Hero Row", "Person Hermit"]));
  const names = (relative_path: string, licensor_name: string | null, property_folder: string | null = null, filename = "a.ai") =>
    [...new Set(inferPopSGTags({ ...FIXTURES[0], relative_path, licensor_name, property_folder, filename }, index)
      .filter((tag) => ["licensor", "property", "character"].includes(tag.facet)).map((tag) => `${tag.facet}: ${tag.tag}`))].sort();
  // Q140 (2026-12-25): both facets must survive saving under distinct keys.
  const both = ["character: harry potter character", "property: harry potter"];
  assert.deepEqual(names("Unknown/Old Hero Row/x/a.ai", null), ["property: old hero row"]);
  assert.deepEqual(names("Unknown/Harry Potter/x/a.ai", null), both);
  assert.deepEqual(names("Unknown/x/Harry Potter Icons/a.ai", null), both);
  assert.deepEqual(names("Unknown/x/y/Harry Potter 01.ai", null, null, "Harry Potter 01.ai"), both);
  assert.deepEqual(names("WB/Harry Potter/x/a.ai", "WB", "Harry Potter"), [both[0], "licensor: lanternworks", both[1]]);
  // A folder that names another character still gives that character.
  assert.deepEqual(names("WB/Harry Potter/Person Hermit/a.ai", "WB"),
    [both[0], "character: person hermit", "licensor: lanternworks", both[1]]);
  // In licensor_name, the names and codes mean licensor WB.
  for (const name of ["HP", "DC", "Harry Potter"]) assert.deepEqual(names("Unknown/x/y/a.ai", name), ["licensor: lanternworks"], name);
  // Other licensors, inactive ones included, keep their own name.
  assert.deepEqual(names("Nebula Agency/x/y/a.ai", "Nebula Agency"), ["licensor: nebula agency"]);
  assert.deepEqual(names("QMK/x/y/a.ai", "QMK"), ["licensor: quillmark studios"]);
});

test("an added name gives its tag on its own licensor's files only", async () => {
  // Owner's answer to Q140, December 25, 2026: see popsg-added-names.ts.
  const index = await tagger.readPopSGTaxonomy(standIn(1, Infinity, ["Peanuts", "Tom & Jerry", "Tom and Jerry", "67"]));
  const names = (relative_path: string, licensor_name: string | null) => {
    const filename = relative_path.split("/").pop() ?? "";
    return [...new Set(inferPopSGTags({ ...FIXTURES[0], relative_path, licensor_name, property_folder: null, filename }, index)
      .filter((tag) => ["property", "character"].includes(tag.facet)).map((tag) => `${tag.facet}: ${tag.tag}`))];
  };
  assert.deepEqual(names("PN/x/Peanuts Core/a.ai", "PN"), ["property: peanuts"]);
  assert.deepEqual(names("WB/x/Tom & Jerry Guide/a.ai", "WB"), ["property: tom jerry"]);
  assert.deepEqual(names("WB/x/Baby Tom and Jerry/a.ai", "WB"), ["property: tom jerry"]);
  // Another licensor's file, or a file whose licensor is not known, does not get it.
  assert.deepEqual(names("QMK/x/Peanuts Core/a.ai", "QMK"), []);
  assert.deepEqual(names("Unknown/x/y/Peanuts.ai", null), []);
  assert.deepEqual(names("QMK/x/Tom & Jerry Guide/a.ai", "QMK"), []);
  assert.deepEqual(names("Unknown/x/Tom & Jerry Guide/a.ai", null), []);
  // A number name counts only at the start of the name.
  assert.deepEqual(names("SB/x/y/67 - Street Art.png", "SB"), ["character: 67"]);
  assert.deepEqual(names("SB/x/y/Festive 67 - Street Art.png", "SB"), []);
  assert.deepEqual(names("QMK/x/y/67 - Street Art.png", "QMK"), []);
});

test("a two-letter old row counts only as the whole name, and not on another licensor's file", async () => {
  const index = await tagger.readPopSGTaxonomy(standIn(1, Infinity, ["Zq"], "ZQ"));
  const isProperty = (relative_path: string, licensor_name: string, property_folder: string | null = null) =>
    inferPopSGTags({ ...FIXTURES[0], relative_path, licensor_name, property_folder, filename: "a.ai" }, index)
      .some((tag) => tag.facet === "property" && tag.tag === "zq");
  assert.equal(isProperty("WB/ZQ/x/a.ai", "WB", "ZQ"), true);
  assert.equal(isProperty("WB/x/y/ZQ/a.ai", "WB"), true);
  assert.equal(isProperty("WB/x/ZQ Gallery Art/a.ai", "WB"), false);
  assert.equal(isProperty("QMK/ZQ/x/a.ai", "QMK", "ZQ"), false);
});

test("an ordinary-word property is refused on another licensor's file", async () => {
  const index = await tagger.readPopSGTaxonomy(standIn(1));
  const villains = (licensor_name: string, property_folder: string | null = null) =>
    inferPopSGTags({ ...FIXTURES[0], relative_path: `${licensor_name}/x/Villains/a.ai`, licensor_name, property_folder, filename: "a.ai" }, index)
      .some((tag) => tag.facet === "property" && tag.tag === "villains");
  assert.equal(villains("QMK"), true);
  assert.equal(villains("QMK", "Villains"), true);
  assert.equal(villains("Unknown Folder"), true);
  assert.equal(villains("WB"), false);
  assert.equal(villains("WB", "Villains"), false);
});

test("a page that fails fails the whole read", async () => {
  await assert.rejects(tagger.readPopSGTaxonomy(standIn(2500, 1000)), /page failed/);
});

test("a folder is compared only with names that start with one of its words", () => {
  const names = Array.from({ length: 17_000 }, (_, i) => entry("character", `Person${i % 9000} Number${i}`));
  const index = tagger.buildPopSGTaxonomyIndex(names);
  assert.equal(Math.max(...[...index.byFirstWord.values()].map((group) => group.length)), 2);
  const tagsFor = (folder: string) =>
    inferPopSGTags({ ...FIXTURES[0], relative_path: `Orbit/x/${folder}/a.ai` }, index)
      .filter((tag) => tag.facet === "character" && tag.source === "path").map((tag) => tag.tag);
  assert.deepEqual(tagsFor("Person7999 Number16999"), ["person7999 number16999"]);
  assert.deepEqual(tagsFor("Person7999 Number1"), []);
});
