import assert from "node:assert/strict";
import test from "node:test";
import { logger } from "../logger.js";
import type { DesignFile } from "../superseded-rule.js";
import { followMayRun } from "./late-licensing.js";
import { type LabelStore, refreshSupersededLabels, refreshWhenDue, type StoredLabel } from "./superseded-labels.js";

const id = (n: number) => String(n).padStart(6, "0");

/** A file with an invented name; one in an OLD folder gets the label. */
const file = (n: number, folder = "OLD"): DesignFile => ({
  id: id(n), file_type: "ai", filename: `owl ${n}x.ai`, relative_path: `Decor/${folder}/owl ${n}x.ai`, file_size: n, modified_at: "2026-01-01T12:00:00Z",
});
const files = (count: number, folder?: string) => Array.from({ length: count }, (_, n) => file(n, folder));

/** A database in memory that returns and accepts what the real one does. */
function fakeStore(catalog: DesignFile[], labels: StoredLabel[] = []) {
  const stored = new Map(labels.map((row) => [row.asset_id, row]));
  const writes: Array<{ set: number; clear: number }> = [];
  const page = <T>(rows: T[], idOf: (row: T) => string, after: string | null) =>
    rows.filter((row) => after === null || idOf(row) > after).sort((a, b) => idOf(a) < idOf(b) ? -1 : 1).slice(0, 1000);
  const store: LabelStore = {
    files: async (after) => page(catalog, (row) => row.id, after),
    stored: async (after) => page([...stored.values()], (row) => row.asset_id, after),
    apply: async (set, clear) => {
      writes.push({ set: set.length, clear: clear.length });
      for (const row of set) stored.set(row.asset_id, row);
      for (const key of clear) stored.delete(key);
      return { set_count: set.length, cleared_count: clear.length };
    },
  };
  return { store, stored, writes };
}

const always = async () => true;

/** Every line logged during the work. */
async function logged(level: "info" | "error", work: () => Promise<unknown>): Promise<unknown[][]> {
  const lines: unknown[][] = [];
  const original = logger[level];
  logger[level] = (...line: unknown[]) => { lines.push(line); };
  try { await work(); } finally { logger[level] = original; }
  return lines;
}

test("saves the labels, and a second run writes nothing", async () => {
  const older: DesignFile = { ...file(1, "Art"), filename: "ABC12XYZQ01 art.ai", relative_path: "Decor/Art/ABC12XYZQ01 art.ai" };
  const newer: DesignFile = { ...file(2, "Art"), filename: "ABC12XYZQ01 art v2.ai", relative_path: "Decor/Art/ABC12XYZQ01 art v2.ai", modified_at: "2026-02-01T12:00:00Z" };
  const { store, stored, writes } = fakeStore([older, newer, file(3)]);
  assert.equal(await refreshSupersededLabels(store, always), true);
  assert.deepEqual([...stored.values()].sort((a, b) => a.asset_id < b.asset_id ? -1 : 1), [
    { asset_id: id(1), reason: "name", newer_asset_id: id(2) },
    { asset_id: id(3), reason: "folder", newer_asset_id: null },
  ]);
  assert.deepEqual(writes, [{ set: 2, clear: 0 }]);
  assert.equal(await refreshSupersededLabels(store, always), true);
  assert.equal(writes.length, 1);
});

test("a changed reason or newer file is saved again", async () => {
  const { store, stored, writes } = fakeStore([file(1), file(2)], [
    { asset_id: id(1), reason: "name", newer_asset_id: null }, { asset_id: id(2), reason: "folder", newer_asset_id: id(1) },
  ]);
  await refreshSupersededLabels(store, always);
  assert.deepEqual(writes, [{ set: 2, clear: 0 }]);
  assert.deepEqual([...stored.values()].map((row) => [row.reason, row.newer_asset_id]), [["folder", null], ["folder", null]]);
});

test("a failed read writes nothing", async () => {
  for (const part of ["files", "stored"] as const) {
    const { store, writes } = fakeStore(files(2500), files(2500, "Art").map((row) => ({ asset_id: row.id, reason: "name", newer_asset_id: null })));
    const read = store[part];
    let pages = 0;
    store[part] = (async (after: string | null) => { if (++pages === 2) throw new Error("page failed"); return read(after); }) as never;
    await assert.rejects(refreshSupersededLabels(store, always), /page failed/);
    assert.deepEqual(writes, [], part);
  }
});

test("reads on after a short page, so a lower limit in the database hides nothing", async () => {
  const { store, stored } = fakeStore(files(25));
  const { files: read } = store;
  store.files = async (after) => (await read(after)).slice(0, 10);
  await refreshSupersededLabels(store, always);
  assert.equal(stored.size, 25);
  store.files = async () => [file(1)];
  await assert.rejects(refreshSupersededLabels(store, always), /did not advance/);
});

test("safety stop", async () => {
  const labels = (count: number): StoredLabel[] => files(count).map((row) => ({ asset_id: row.id, reason: "folder", newer_asset_id: null }));
  const empty = fakeStore([], labels(1001));
  const errors = await logged("error", () => refreshSupersededLabels(empty.store, always));
  assert.deepEqual(empty.writes, [], "an empty catalog");
  assert.deepEqual(errors.map(([, counts]) => counts), [{ files: 0, stored: 1001, found: 0, wouldClear: 1001 }]);

  const moved = fakeStore(files(499), labels(1001));
  await logged("error", () => refreshSupersededLabels(moved.store, always));
  assert.deepEqual(moved.writes, [], "more than half would go");

  const half = fakeStore(files(501), labels(1002));
  await refreshSupersededLabels(half.store, always);
  assert.equal(half.stored.size, 501, "exactly half may go");

  const few = fakeStore([], labels(1000));
  await refreshSupersededLabels(few.store, always);
  assert.equal(few.stored.size, 0, "a small number may go");
});

test("a file that loses its reason is cleared", async () => {
  const { store, stored, writes } = fakeStore([file(1), file(2, "Art")], [1, 2, 3].map((n) => ({ asset_id: id(n), reason: "folder", newer_asset_id: null })));
  await refreshSupersededLabels(store, always);
  assert.deepEqual([...stored.keys()], [id(1)], "one moved out of the OLD folder, one left the catalog");
  assert.deepEqual(writes, [{ set: 0, clear: 2 }]);
});

test("a refused time of day does nothing", async () => {
  const { store, writes } = fakeStore(files(2500));
  let reads = 0;
  const { files: read } = store;
  store.files = async (after) => { reads++; return read(after); };
  const night = async () => followMayRun(undefined, 0, new Date("2026-12-30T08:00:00Z"));
  assert.equal(await refreshSupersededLabels(store, night), false);
  assert.equal(reads, 0);
  // A job that starts halfway: the run is dropped, and the next one begins again.
  assert.equal(await refreshSupersededLabels(store, async () => reads < 2), false);
  assert.equal(reads, 2);
  assert.deepEqual(writes, []);
});

test("changes above 500 are split", async () => {
  const { store, stored, writes } = fakeStore(files(1200), Array.from({ length: 100 }, (_, n) => ({ asset_id: id(5000 + n), reason: "name", newer_asset_id: null })));
  await refreshSupersededLabels(store, always);
  assert.deepEqual(writes.map(({ set, clear }) => set + clear), [500, 500, 300]);
  assert.equal(stored.size, 1200);
});

test("logs counts and never a file name", async () => {
  const { store } = fakeStore([file(1), file(2, "Art")], [{ asset_id: id(9), reason: "name", newer_asset_id: null }]);
  const lines = await logged("info", () => refreshSupersededLabels(store, always));
  assert.deepEqual(lines, [["superseded-labels: finished", { files: 2, byName: 0, byFolder: 1, set: 1, cleared: 1, seconds: 0 }]]);
});

test("one finished comparison a day; one that gave way or failed is repeated", async () => {
  let runs = 0;
  const start = 3e12;
  const run = (minutes: number, finish: () => Promise<boolean>) => refreshWhenDue(start + minutes * 60_000, () => { runs++; return finish(); });
  await run(0, async () => false);
  await assert.rejects(run(15, async () => { throw new Error("read failed"); }));
  await run(30, always);
  await run(45, always);
  assert.equal(runs, 3);
  await run(30 + 24 * 60, always);
  assert.equal(runs, 4);
});
