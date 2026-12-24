import test from "node:test";
import assert from "node:assert/strict";
import { cachedLoader, folderScore, normName, resolvePopSGGuide, type PopSGCatalog } from "./popsg-catalog-guide.js";

const ch = (id: string, name: string) => ({ id, name });
const many = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => ch(`${prefix}${i}`, `${prefix} Person ${i}`));
const catalog = (): PopSGCatalog => ({
  licensorMap: { "studio a": ["L1"], "studio b": ["L2"], "big studio": ["L3"], "empty": [] },
  licensors: new Map([["L1", "Studio A Inc"], ["L2", "Studio B"], ["L3", "Big Studio"]]),
  properties: [
    { id: "P1", licensor_id: "L1", name: "Sky Rangers", names: ["Sky Rangers"] },
    { id: "P2", licensor_id: "L1", name: "Sky Rangers & Friends (Classic)", names: ["Sky Rangers & Friends (Classic)"] },
    { id: "P3", licensor_id: "L1", name: "Moon Pals: Animated Series", names: ["Moon Pals: Animated Series", "MP"] },
    { id: "P4", licensor_id: "L2", name: "Sky Rangers", names: ["Sky Rangers"] },
    { id: "P5", licensor_id: "L3", name: "Huge Show", names: ["Huge Show"] },
  ],
  propertyCharacters: new Map([["P1", [ch("c1", "Captain Sky")]], ["P2", [ch("c2", "Pal Bot")]], ["P3", [ch("c3", "Moony"), ch("c4", "Moony Logo")]],
    ["P4", [ch("c9", "Wrong Licensor Guy")]], ["P5", many(401, "h")]]),
  licensorCharacters: new Map([["L1", [ch("c1", "Captain Sky"), ch("c2", "Pal Bot"), ch("c3", "Moony")]], ["L3", many(500, "x")]]),
  characterById: new Map([
    ["c1", { id: "c1", name: "Captain Sky", licensor_id: "L1" }],
    ["c2", { id: "c2", name: "Pal Bot", licensor_id: "L1" }],
    ["c3", { id: "c3", name: "Moony", licensor_id: "L1" }],
    ["c9", { id: "c9", name: "Wrong Licensor Guy", licensor_id: "L2" }],
    ...many(500, "x").map(c => [c.id.toLowerCase(), { ...c, licensor_id: "L3" }] as const),
  ]),
});
const f = (licensor_name: string, property_folder: string | null, style_guide_folder: string | null = null) => ({ licensor_name, property_folder, style_guide_folder });

test("normalizes ampersands, brackets and a leading article", () => {
  assert.equal(normName("The Sky Rangers & Friends (Classic)"), "sky rangers and friends");
  assert.equal(folderScore("Sky Rangers", "Sky Rangers"), 2);
  assert.equal(folderScore("Moon Pals", "Moon Pals: Animated Series"), 1);
  assert.equal(folderScore("2018", "Anything (2018)"), 0);
});

test("exact property match wins over a containing name", () => {
  const g = resolvePopSGGuide(f("Studio A", "Sky Rangers"), catalog());
  assert.deepEqual(g.propertyIds, ["P1"]);
  assert.deepEqual(g.characters.map(c => c.id), ["c1"]);
  assert.ok(g.allowedNames.has("sky rangers") && g.allowedNames.has("captain sky"));
});

test("matches only properties of the mapped licensor", () => {
  const g = resolvePopSGGuide(f("STUDIO B", "Sky Rangers"), catalog());
  assert.deepEqual(g.propertyIds, ["P4"]);
  assert.ok(!g.characters.some(c => c.id === "c1"));
});

test("containment match and logo labels are never characters", () => {
  const g = resolvePopSGGuide(f("Studio A", "Moon Pals"), catalog());
  assert.deepEqual(g.propertyIds, ["P3"]);
  assert.deepEqual(g.characters.map(c => c.name), ["Moony"]);
});

test("style-guide folder is tried before the property folder", () => {
  const g = resolvePopSGGuide(f("Studio A", "_HOLIDAY", "Moon Pals"), catalog());
  assert.deepEqual(g.propertyIds, ["P3"]);
});

test("generic folder falls back to a small licensor list", () => {
  const g = resolvePopSGGuide(f("Studio A", "_HOLIDAY"), catalog());
  assert.deepEqual(g.propertyIds, []);
  assert.equal(g.characters.length, 3);
});

test("too many characters gives none", () => {
  assert.equal(resolvePopSGGuide(f("Big Studio", "Misc"), catalog()).characters.length, 0);
  assert.equal(resolvePopSGGuide(f("Big Studio", "Huge Show"), catalog()).characters.length, 0);
});

test("a folder named after the licensor matches no property", () => {
  const g = resolvePopSGGuide(f("Studio A", "Studio A Packaging"), catalog());
  assert.deepEqual(g.propertyIds, []);
});

test("unmapped licensor folder gets no candidates", () => {
  for (const name of ["Unknown", "empty"]) {
    const g = resolvePopSGGuide(f(name, "Sky Rangers"), catalog(), ["c1"]);
    assert.equal(g.characters.length, 0); assert.equal(g.allowedNames.size, 0);
  }
});

test("Phase 2 file-name candidates give characters to oversized generic folders (#1505)", () => {
  const g = resolvePopSGGuide(f("Big Studio", "Misc"), catalog(), ["x0", "x1"]);
  assert.deepEqual(g.characters.map(c => c.id), ["x0", "x1"]);
  assert.ok(g.allowedNames.has("x person 0") && g.allowedNames.has("x person 1"));
});

test("Phase 2 unions with property candidates and drops cross-licensor ids (#1505)", () => {
  const g = resolvePopSGGuide(f("Studio A", "Sky Rangers"), catalog(), ["c1", "c3", "c9"]);
  assert.deepEqual(g.characters.map(c => c.id), ["c1", "c3"]);
  assert.ok(!g.characters.some(c => c.id === "c9"));
});

test("Phase 2 keeps the 400-character cap (#1505)", () => {
  const over = many(405, "x").map(c => c.id);
  assert.equal(resolvePopSGGuide(f("Big Studio", "Misc"), catalog(), over).characters.length, 0);
  const cat = catalog();
  cat.propertyCharacters.set("P6", [ch("c1", "Captain Sky")]);
  cat.properties.push({ id: "P6", licensor_id: "L3", name: "Tiny Big Show", names: ["Tiny Big Show"] });
  const keepPhase1 = resolvePopSGGuide(f("Big Studio", "Tiny Big Show"), cat, over);
  assert.deepEqual(keepPhase1.characters.map(c => c.id), ["c1"]);
});

test("cachedLoader shares one read, refreshes hourly and keeps the old copy when a refresh fails (#1466, #1509)", async () => {
  let now = 0, reads = 0, fail = false;
  const load = cachedLoader("test", async () => { reads++; if (fail) throw new Error("down"); return reads; }, () => now);
  assert.deepEqual(await Promise.all([load(), load(), load()]), [1, 1, 1]);
  now = 3_600_001; fail = true;
  assert.deepEqual(await Promise.all([load(), load()]), [1, 1]);
  assert.equal(reads, 2);
  fail = false;
  assert.equal(await load(), 3);
  const cold = cachedLoader("cold", async () => { throw new Error("down"); });
  await assert.rejects(cold(), /down/);
});
