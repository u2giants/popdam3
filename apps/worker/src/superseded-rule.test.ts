import assert from "node:assert/strict";
import test from "node:test";
import { type DesignFile, findSuperseded } from "./superseded-rule.js";

// Every name is invented. ABC12XYZQ01 stands for a style number.
const DAY = 24 * 3600;
const START = Date.parse("2026-01-01T12:00:00Z");

/** A file saved `seconds` after the start. Its path is its id unless one is given. */
function file(path: string, seconds: number, size: number | null = 1000 + seconds, id = path): DesignFile {
  const filename = path.slice(path.lastIndexOf("/") + 1);
  return {
    id, filename, relative_path: path, file_size: size,
    file_type: filename.slice(filename.lastIndexOf(".") + 1).toLowerCase(),
    modified_at: new Date(START + seconds * 1000).toISOString(),
  };
}

/** Files in one folder, saved a day apart in the given order. */
const inOrder = (...names: string[]) => names.map((name, day) => file(`Decor/${name}`, day * DAY));

/** The labelled files, each with its reason and newer file. */
const labels = (files: DesignFile[]) =>
  Object.fromEntries([...findSuperseded(files)].map(([id, { reason, newerAssetId }]) => [id, [reason, newerAssetId]]));

/** Whether the second name counts as a newer version of the first. */
const replaces = (older: string, newer: string) => {
  const found = labels(inOrder(older, newer));
  if (!Object.keys(found).length) return false;
  assert.deepEqual(found, { [`Decor/${older}`]: ["name", `Decor/${newer}`] });
  return true;
};

test("the examples of the plan", () => {
  assert.ok(replaces("ABC12XYZQ01 art.psd", "ABC12XYZQ01 art_051224.psd"));
  assert.ok(!replaces("ABC12XYZQ01 art_051224.psd", "ABC12XYZQ01 art.psd"), "name and date disagree");
  assert.deepEqual(labels([file("a/ABC12XYZQ01 art.psd", 0, 500), file("a/ABC12XYZQ01 art (1).psd", DAY, 500)]), {}, "same size");
  assert.ok(!replaces("Owl v1.ai", "Owl v2.ai"), "no style number");
  assert.ok(!replaces("Night Owl v1.ai", "Night Owl v2.ai"), "no style number, longer name");
  assert.ok(!replaces("ABC12XYZQ01 art.psd", "ABC12XYZQ01 art copy.psd"));
});

test("every ruled way to mark a newer file", () => {
  for (const mark of [
    " (2)", "_051224", " 05122024", " 20240512", " 5-12-24", " 2024-05-12", " May 12 2024", " version 2", " v2", "v2", " v2b",
    " rev 2", " R1", " round 2", " revised", " rev", " updated", " newest", " new", " final 2", " final", " fixed", " edited", " remake", " replacement",
  ]) assert.ok(replaces("ABC12XYZQ01 art.psd", `ABC12XYZQ01 art${mark}.psd`), mark);
  for (const mark of [" copy", " 2", " wip", " approved"]) assert.ok(!replaces("ABC12XYZQ01 art.psd", `ABC12XYZQ01 art${mark}.psd`), mark);
});

test("a style number is never a marker", () => {
  // The last characters read as a version or a date.
  assert.ok(!replaces("ABC12XYZ.psd", "ABC12XYZQV2.psd"));
  assert.ok(!replaces("art ABC12.psd", "art ABC12051224.psd"));
  assert.ok(!replaces("ABC12.psd", "ABC12051224.psd"));
  // A shorter code: the marker is glued to something that is not a plain word.
  assert.ok(!replaces("art AB12.psd", "art AB12v2.psd"));
});

test("removes several markers", () => {
  assert.ok(replaces("ABC12XYZQ01 art.psd", "ABC12XYZQ01 art_REV_051224.psd"));
  assert.deepEqual(labels(inOrder("ABC12XYZQ01 art.psd", "ABC12XYZQ01 art_v2.psd", "ABC12XYZQ01 art_REV_051224.psd")), {
    "Decor/ABC12XYZQ01 art.psd": ["name", "Decor/ABC12XYZQ01 art_REV_051224.psd"],
    "Decor/ABC12XYZQ01 art_v2.psd": ["name", "Decor/ABC12XYZQ01 art_REV_051224.psd"],
  }, "all point to the newest");
});

test("one spelling for the usual words, and only the last part is the ending", () => {
  assert.ok(replaces("ABC12XYZQ01 Tech Pack.pdf", "ABC12XYZQ01_techpack_v2.pdf"));
  assert.ok(replaces("ABC12XYZQ01 mock-up.psd", "ABC12XYZQ01 MOCKUP rev.PSD"));
  assert.ok(replaces("ABC12XYZQ01 art.v1.5 front.psd", "ABC12XYZQ01 art.v1.5 front v2.psd"));
  assert.ok(!replaces("ABC12XYZQ01 art.psd", "ABC12XYZQ01 art v2.ai"), "another type");
  assert.deepEqual(labels([file("a/ABC12XYZQ01 art.psd", 0), file("b/ABC12XYZQ01 art v2.psd", DAY)]), {}, "another folder");
});

test("short and marker-only names never throw", () => {
  const names = ["v2.ai", "new.ai", "(1).ai", "a.ai", "051224.ai", "final final final.ai", " .ai", "-.ai", `${"x".repeat(5000)} v2.ai`, `${" new".repeat(2000)}.ai`, "...ai"];
  assert.deepEqual(labels(inOrder(...names)), {});
  assert.deepEqual(labels([{ ...file("ai", 0), file_type: "ai" }, { ...file("", 1), file_type: "ai" }]), {});
});

test("design ideas are not versions", () => {
  assert.ok(!replaces("Night Owl (1).ai", "Night Owl (2).ai"));
  assert.ok(replaces("Night Owl 051224.ai", "Night Owl 061224.ai"), "a date says which one is newer");
  assert.ok(!replaces("ABC12XYZQ01 owl v1.ai", "ABC12XYZQ01 owl v2.ai"), "no plain file");
  assert.ok(!replaces("Night Owl.ai", "Night Owl v2.ai"), "no full style number");
  assert.ok(!replaces("Night Owl.ai", "Night Owl version 2.ai"));
  assert.ok(!replaces("ABC12XYZQ01 owl (1).ai", "ABC12XYZQ01 owl (2).ai"));
  assert.ok(replaces("Night Owl.ai", "Night Owl (1).ai"));
  assert.ok(!replaces("Owl.ai", "Owl v2.ai"), "the name left over is too short to compare");
});

test("a lower version saved last cannot replace a higher version", () => {
  const plain = "ABC12XYZQ01 owl.ai";
  const v2 = "ABC12XYZQ01 owl v2.ai";
  assert.deepEqual(labels(inOrder(plain, v2, "ABC12XYZQ01 owl v1.ai")), {});
  assert.deepEqual(labels(inOrder(plain, "ABC12XYZQ01 owl ver10.ai", v2)), {});
  assert.deepEqual(labels(inOrder(plain, "ABC12XYZQ01 owl v1.ai", v2)), {
    [`Decor/${plain}`]: ["name", `Decor/${v2}`],
    "Decor/ABC12XYZQ01 owl v1.ai": ["name", `Decor/${v2}`],
  });
});

test("sync conflict files are left out", () => {
  assert.ok(!replaces("ABC12XYZQ01 art.psd", "ABC12XYZQ01 art_Conflict_v2.psd"));
  assert.ok(!replaces("ABC12XYZQ01 art conflict.psd", "ABC12XYZQ01 art conflict 051224.psd"));
});

test("pictures, hidden files and helper folders are left out", () => {
  const pair = (folder: string) => labels([file(`${folder}/ABC12XYZQ01 art.psd`, 0), file(`${folder}/ABC12XYZQ01 art v2.psd`, DAY)]);
  for (const folder of ["Photos", "Links", "Assets", "Brand Assets", "Fonts", "Reference", "Stock Images"]) assert.deepEqual(pair(`Decor/${folder}`), {}, folder);
  assert.equal(Object.keys(pair("Decor/Artwork")).length, 1);
  assert.deepEqual(labels([file("OLD/a.jpg", 0), file("OLD/.a.psd", 0)]), {});
});

test("a name that ends in old", () => {
  assert.deepEqual(labels(inOrder("Owl old.ai", "Fox_OLD2.ai", "Gold.ai", "Marigold.ai")), { "Decor/Owl old.ai": ["name", null], "Decor/Fox_OLD2.ai": ["name", null] });
});

test("old must be a word", () => {
  for (const folder of ["Gold", "Golden", "Bold", "Unfolded", "Marigold Art"]) assert.deepEqual(labels([file(`${folder}/owl.ai`, 0)]), {}, folder);
  for (const folder of ["OLD", "_old", "z_Old", "Old Art", "art old", "Art_OLD", "Archive", "archived", "Previous Versions", "DO NOT USE", "do_not_use", "Dont Use"]) {
    assert.deepEqual(labels([file(`Decor/${folder}/Sub/owl.ai`, 0)]), { [`Decor/${folder}/Sub/owl.ai`]: ["folder", null] }, folder);
  }
});

test("only the four ruled folder kinds", () => {
  for (const folder of ["Rejected", "Unused", "Backup", "Discontinued"]) assert.deepEqual(labels([file(`${folder}/owl.ai`, 0)]), {}, folder);
});

test("dates must agree with the name", () => {
  const pair = (seconds: number) => labels([file("a/ABC12XYZQ01 art.psd", 0, 1, "1"), file("a/ABC12XYZQ01 art v2.psd", seconds, 2, "2")]);
  assert.deepEqual(pair(-DAY), {}, "the marked file is older");
  assert.deepEqual(pair(0), {}, "equal dates");
  assert.deepEqual(pair(3600), {}, "an hour apart");
  assert.deepEqual(pair(3601), { 1: ["name", "2"] });
  // Equal dates: the higher id wins, whatever the order of the list.
  const tie = [file("a/ABC12XYZQ01 art.psd", 0, 1, "1"), file("a/ABC12XYZQ01 art v2.psd", DAY, 2, "2"), file("a/ABC12XYZQ01 art v3.psd", DAY, 3, "3")];
  assert.deepEqual(labels(tie), { 1: ["name", "3"] });
  assert.deepEqual(labels(tie.reverse()), { 1: ["name", "3"] });
  assert.throws(() => findSuperseded([{ ...file("a/owl.ai", 0), modified_at: "" }]), /no readable saved date/);
});

test("a plain copy is not a version", () => {
  const pair = (older: number | null, newer: number | null) =>
    Object.keys(labels([file("a/ABC12XYZQ01 art.psd", 0, older), file("a/ABC12XYZQ01 art v2.psd", DAY, newer)])).length;
  assert.equal(pair(500, 500), 0);
  assert.equal(pair(0, 0), 0);
  assert.equal(pair(null, null), 0, "two unknown sizes count as equal");
  assert.equal(pair(null, 0), 0);
  assert.equal(pair(null, 500), 1);
});

test("newer file in an OLD folder", () => {
  const old = (seconds: number, name = "ABC12XYZQ01 art.psd") => file(`Decor/OLD/${name}`, seconds, 1, "old");
  const outside = (seconds: number, id = "out", name = "ABC12XYZQ01_Art.psd") => file(`Decor/${id}/${name}`, seconds, 1, id);
  assert.deepEqual(labels([old(DAY), outside(0)]), {}, "newer than the one outside: no label (owner's choice B)");
  assert.deepEqual(labels([old(DAY), outside(0), outside(2 * DAY, "newest")]), { old: ["folder", "newest"] }, "older than one of them");
  assert.deepEqual(labels([old(DAY), outside(DAY)]), { old: ["folder", null] }, "equal dates: label, no link");
  assert.deepEqual(labels([old(DAY), file("Decor/archive/ABC12XYZQ01 art.psd", 0, 1, "archived")]), { old: ["folder", null], archived: ["folder", null] }, "none outside");
  assert.deepEqual(labels([old(0, "owl.ai"), outside(DAY, "out", "owl.ai")]), { old: ["folder", null] }, "no style number: label, no link");
});
