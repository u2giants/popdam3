import assert from "node:assert/strict";
import test from "node:test";
import type { DB } from "../supabase.js";
import { forEachAtOnce, inSaveOrder, type PopSGTagCandidate } from "./popsg-tags.js";
import {
  applyOfficialProperties, parseOfficialPropertySetting, readOfficialProperties, readOfficialPropertySetting,
} from "./popsg-official-property.js";

const setting = (mode: string, files = "all", listed: Record<string, string[]> = {}) =>
  parseOfficialPropertySetting({ mode, files, listed });
const row = (id: string, name: string) =>
  ({ style_guide_file_id: id, property_name: name, source_system: "site", resolution_id: "decision-1" });
const folder = (
  tag: string,
  facet: PopSGTagCandidate["facet"] = "property",
  source: "path" | "filename" = "path",
): PopSGTagCandidate =>
  ({ tag, display_name: tag, facet, source, confidence: 0.97, inherited: source === "path", evidence: {} });
const properties = (tags: PopSGTagCandidate[]) =>
  tags.filter((tag) => tag.facet === "property").map((tag) => `${tag.source}:${tag.tag}`).sort();
const rpcClient = (answer: unknown, calls: unknown[] = []) => ({
  rpc: async (_name: string, args: { p_file_ids: string[] }) => {
    calls.push(args.p_file_ids);
    return answer;
  },
}) as unknown as DB;

test("without a setting nothing is looked up and every tag stays", async () => {
  const off = parseOfficialPropertySetting(undefined);
  const calls: unknown[] = [];
  assert.equal((await readOfficialProperties(["a"], off, rpcClient({ data: [], error: null }, calls))).size, 0);
  assert.equal(calls.length, 0);
  const tags = [folder("castle"), folder("winter", "season")];
  assert.deepEqual(applyOfficialProperties("a", tags, [], off), tags);
});

test("add keeps the folder's Property, replace takes its place, and both keep other tags", () => {
  const tags = [folder("castle"), folder("castle", "property", "filename"), folder("winter", "season")];
  const add = applyOfficialProperties("a", tags, [row("a", "Castle Movie")], setting("add"));
  assert.deepEqual(properties(add), ["filename:castle", "path:castle", "path:castle movie"]);
  assert.deepEqual(add.at(-1)?.evidence,
    { official_property: "Castle Movie", source_system: "site", resolution_id: "decision-1" });
  const replace = applyOfficialProperties("a", tags, [row("a", "Castle Movie")], setting("replace"));
  assert.deepEqual(properties(replace), ["path:castle movie"]);
  assert.ok(replace.some((tag) => tag.tag === "winter"));
});

test("replace leaves no matching filename Property for folder consensus", () => {
  const tags = [folder("castle", "property", "filename")];
  const official = [row("a", "Castle")];
  assert.deepEqual(properties(applyOfficialProperties("a", tags, official, setting("replace"))), ["path:castle"]);
  assert.deepEqual(properties(applyOfficialProperties("a", tags, official, setting("add"))),
    ["filename:castle", "path:castle"]);
});

test("a file without an official Property keeps its folder Property in every mode", () => {
  for (const mode of ["off", "add", "replace"]) {
    assert.deepEqual(properties(applyOfficialProperties("a", [folder("castle")], [], setting(mode))), ["path:castle"]);
  }
});

test("the same name from folder and record is saved once, with the record as evidence", () => {
  const tags = applyOfficialProperties("a", [folder("castle")], [row("a", "Castle")], setting("add"));
  assert.equal(tags.length, 1);
  assert.equal(tags[0].evidence.resolution_id, "decision-1");
});

test("without add, a listed file keeps its name only while nothing else gives it a Property", () => {
  for (const mode of ["off", "replace"]) {
    for (const files of ["all", "listed"]) {
      const s = setting(mode, files, { "Old Name": ["a"] });
      const run = (id: string, tags: PopSGTagCandidate[], official = [] as ReturnType<typeof row>[]) =>
        properties(applyOfficialProperties(id, tags, official, s));
      assert.deepEqual(run("a", [folder("winter", "season")]), ["path:old name"]);
      assert.deepEqual(run("a", [folder("castle")]), ["path:castle"]);
      assert.deepEqual(run("a", [], [row("a", "Castle Movie")]), ["path:castle movie"]);
      assert.deepEqual(run("b", []), []);
    }
  }
});

test("add always keeps a listed file's name beside the other Properties, and only once", () => {
  const s = setting("add", "all", { "Old Name": ["a"] });
  const run = (tags: PopSGTagCandidate[], official = [] as ReturnType<typeof row>[]) =>
    properties(applyOfficialProperties("a", tags, official, s));
  assert.deepEqual(run([]), ["path:old name"]);
  assert.deepEqual(run([], [row("a", "Castle Movie")]), ["path:castle movie", "path:old name"]);
  assert.deepEqual(run([folder("castle")], [row("a", "Castle Movie")]),
    ["path:castle", "path:castle movie", "path:old name"]);
  assert.deepEqual(run([folder("old name")], [row("a", "Castle Movie")]), ["path:castle movie", "path:old name"]);
  assert.deepEqual(run([], [row("a", "Old Name")]), ["path:old name"]);
  assert.deepEqual(properties(applyOfficialProperties("b", [], [row("b", "Castle Movie")], s)), ["path:castle movie"]);
});

test("a listed file's folder tag of the same name becomes its Property, not a second tag", () => {
  const s = setting("add", "all", { "Old Name": ["a"] });
  const tags = applyOfficialProperties("a", [folder("old name", "collection")], [], s);
  assert.deepEqual(tags.map((tag) => `${tag.facet}:${tag.tag}`), ["property:old name"]);
});

test("one call reads the batch: all files, or only the listed ones", async () => {
  const calls: unknown[] = [];
  const client = rpcClient({ data: [row("a", "One"), row("a", "Two")], error: null }, calls);
  const found = await readOfficialProperties(["a", "b"], setting("add"), client);
  assert.deepEqual(found.get("a")?.map((r) => r.property_name), ["One", "Two"]);
  await readOfficialProperties(["a", "b"], setting("replace", "listed", { Old: ["b"] }), client);
  await readOfficialProperties(["a"], setting("add", "listed", { Old: ["b"] }), client);
  assert.deepEqual(calls, [["a", "b"], ["b"]]);
});

test("listed lookup can cover only question 140 files while all listed files keep fallback protection", async () => {
  const calls: unknown[] = [];
  const client = rpcClient({ data: [], error: null }, calls);
  const config = { mode: "replace", files: "listed", listed: { Old: ["a", "b"] } };
  const s = parseOfficialPropertySetting({ ...config, lookupIds: ["a"] });
  await readOfficialProperties(["a", "b", "c"], s, client);
  await readOfficialProperties(["b"], s, client);
  assert.deepEqual(calls, [["a"]]);
  assert.deepEqual(properties(applyOfficialProperties("b", [], [], s)), ["path:old"]);
  assert.deepEqual(properties(applyOfficialProperties("b", [folder("castle")], [], s)), ["path:castle"]);
  assert.throws(() => parseOfficialPropertySetting({ ...config, lookupIds: ["c"] }), /not valid/);
});

test("a failed or cut-off lookup, or a wrong setting, fails the batch", async () => {
  await assert.rejects(
    readOfficialProperties(["a"], setting("add"), rpcClient({ data: null, error: { message: "down" } })), /down/);
  const full = Array.from({ length: 1000 }, () => row("a", "One"));
  await assert.rejects(
    readOfficialProperties(["a"], setting("add"), rpcClient({ data: full, error: null })), /cut off/);
  for (const bad of ["add", {}, { mode: "ad", files: "all" }, { mode: "add", files: "some" },
    { mode: "add", files: "all", listed: { Old: "a" } }]) {
    assert.throws(() => parseOfficialPropertySetting(bad), /not valid/);
  }
  const query = {
    select: () => query, eq: () => query,
    maybeSingle: async () => ({ data: null, error: { message: "no answer" } }),
  };
  await assert.rejects(readOfficialPropertySetting({ from: () => query } as unknown as DB), /no answer/);
});

test("files saved together take their tags in one order", () => {
  const one = inSaveOrder([folder("winter", "season"), folder("castle"), folder("art", "other")]);
  const two = inSaveOrder([folder("art"), folder("winter"), folder("castle", "collection")]);
  assert.deepEqual(one.map((tag) => tag.tag), ["art", "castle", "winter"]);
  assert.deepEqual(two.map((tag) => tag.tag), ["art", "castle", "winter"]);
});

test("every file is saved once, never more than the limit together", async () => {
  const done: number[] = [];
  let open = 0;
  let most = 0;
  await forEachAtOnce(Array.from({ length: 25 }, (_, i) => i), 4, async (item) => {
    most = Math.max(most, ++open);
    await new Promise((resolve) => setTimeout(resolve, item % 3));
    open -= 1;
    done.push(item);
  });
  assert.equal(most, 4);
  assert.deepEqual(done.sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i));
});
