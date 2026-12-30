import assert from "node:assert/strict";
import test from "node:test";
import { buildResultMessage, mergeProgress } from "./operation-progress.js";
import type { BatchResult } from "./types.js";

// Characterization tests: they pin what mergeProgress stores TODAY for every
// case label. Every expected value is a literal written here, so a rewrite that
// changes a count, a field, a key order or a list limit fails a named test.

const NOW = 1_700_000_000_000;
const UUID = "123e4567-e89b-42d3-a456-426614174000";

const batchOf = (fields: Record<string, unknown> = {}): BatchResult =>
  ({ ok: true, done: false, ...fields }) as BatchResult;
const merge = (key: string, prev: Record<string, unknown>, fields: Record<string, unknown> = {}) =>
  mergeProgress(key, prev, batchOf(fields));
const ids = (prefix: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}`);
function assertWindow(list: unknown, length: number, first: unknown, last: unknown): void {
  const items = list as unknown[];
  assert.equal(items.length, length);
  assert.deepStrictEqual(items[0], first);
  assert.deepStrictEqual(items.at(-1), last);
}

// ── ai-tag family (shared body: untagged, new, all, groups, parallel, single-<uuid>) ──

const TAG_LABELS = ["ai-tag-untagged", "ai-tag-new", "ai-tag-all", "ai-tag-groups", "ai-tag-parallel", `ai-tag-single-${UUID}`];
const TAG_KEYS = ["tagged", "skipped", "failed", "visual_analysis_unavailable", "image_unusable", "total", "failure_samples", "skip_samples"];
const EMPTY_TAG = { tagged: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total: 0, failure_samples: [], skip_samples: [] };
const TAG_PREV = { tagged: 10, skipped: 2, failed: 3, visual_analysis_unavailable: 4, image_unusable: 5, total: 100, failure_samples: [{ id: "f1" }], skip_samples: ["s1"] };
const TAG_BATCH = { tagged: 20, skipped: 6, failed: 7, visual_analysis_unavailable: 8, image_unusable: 9, total_count: 500, nextOffset: 50, failure_samples: [{ error: "e1" }], skip_samples: ["s2"] };
// seen = 10 + 2 + 3 + (20 + 6 + 7) = 48; batch_size = 33
const TAG_NORMAL = { tagged: 30, skipped: 8, failed: 10, visual_analysis_unavailable: 12, image_unusable: 14, total: 100, failure_samples: [{ id: "f1" }, { error: "e1", seen: 48, batch_size: 33 }], skip_samples: ["s1", "s2"] };

for (const key of TAG_LABELS) {
  test(`${key}: empty start gives all-zero counts and empty lists`, () => {
    const r = merge(key, {}, {});
    assert.deepStrictEqual(r, EMPTY_TAG);
    assert.deepStrictEqual(Object.keys(r), TAG_KEYS);
  });

  test(`${key}: normal add sums counts, keeps prev total, appends samples`, () => {
    const prev = structuredClone(TAG_PREV);
    const r = merge(key, prev, structuredClone(TAG_BATCH));
    assert.deepStrictEqual(r, TAG_NORMAL);
    assert.deepStrictEqual(Object.keys(r), TAG_KEYS);
  });

  test(`${key}: missing numbers count as 0 and non-array sample lists are ignored`, () => {
    const r = merge(key, { tagged: 5, failure_samples: "x" }, { failed: 2, skip_samples: 3 });
    assert.deepStrictEqual(r, { ...EMPTY_TAG, tagged: 5, failed: 2 });
    assert.deepStrictEqual(Object.keys(r), TAG_KEYS);
  });

  test(`${key}: zero batch counts keep non-zero prev values (zero is not missing)`, () => {
    const r = merge(key, TAG_PREV, { tagged: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total_count: 0 });
    assert.deepStrictEqual(r, TAG_PREV);
  });

  test(`${key}: prev zero counts take the batch values`, () => {
    const prev = { tagged: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total: 0 };
    const r = merge(key, prev, { tagged: 20, skipped: 6, failed: 7, visual_analysis_unavailable: 8, image_unusable: 9, total_count: 500 });
    assert.deepStrictEqual(r, { tagged: 20, skipped: 6, failed: 7, visual_analysis_unavailable: 8, image_unusable: 9, total: 500, failure_samples: [], skip_samples: [] });
  });

  test(`${key}: total is supplied late by batch total_count when prev total is 0 or missing`, () => {
    assert.deepStrictEqual(merge(key, { total: 0 }, { total_count: 7 }), { ...EMPTY_TAG, total: 7 });
    assert.deepStrictEqual(merge(key, {}, { total_count: 7 }), { ...EMPTY_TAG, total: 7 });
  });

  test(`${key}: an already-set total wins over a different batch total_count`, () => {
    assert.deepStrictEqual(merge(key, { total: 100 }, { total_count: 7 }), { ...EMPTY_TAG, total: 100 });
  });

  test(`${key}: object failure samples get seen and batch_size, other samples are untouched`, () => {
    const r = merge(
      key,
      { tagged: 4, skipped: 1, failed: 2, failure_samples: [{ id: "p" }] },
      { tagged: 3, skipped: 2, failed: 1, failure_samples: [{ a: 1 }, "str", null, 5, [1, 2]], skip_samples: [{ k: 1 }] },
    );
    // seen = 4 + 1 + 2 + (3 + 2 + 1) = 13; batch_size = 6. Skip samples are never stamped.
    // The array sample is also an object for typeof, so it is copied into a plain object.
    assert.deepStrictEqual(r, {
      tagged: 7, skipped: 3, failed: 3, visual_analysis_unavailable: 0, image_unusable: 0, total: 0,
      failure_samples: [{ id: "p" }, { a: 1, seen: 13, batch_size: 6 }, "str", null, 5, { 0: 1, 1: 2, seen: 13, batch_size: 6 }],
      skip_samples: [{ k: 1 }],
    });
  });

  test(`${key}: both sample lists keep the newest 200 when one entry goes over`, () => {
    const r = merge(key, { failure_samples: ids("p", 200), skip_samples: ids("s", 200) }, { failure_samples: ["b0"], skip_samples: ["t0"] });
    assertWindow(r.failure_samples, 200, "p1", "b0");
    assertWindow(r.skip_samples, 200, "s1", "t0");
    assert.deepStrictEqual({ ...r, failure_samples: [], skip_samples: [] }, EMPTY_TAG);
  });
}

// ai-tag-popsg adds pass_last_tagged_at to the shared body; it is first in key order.
const POPSG = "ai-tag-popsg";

test("ai-tag-popsg: empty start stores pass_last_tagged_at 0 first", () => {
  const r = merge(POPSG, {}, {});
  assert.deepStrictEqual(r, { pass_last_tagged_at: 0, ...EMPTY_TAG });
  assert.deepStrictEqual(Object.keys(r), ["pass_last_tagged_at", ...TAG_KEYS]);
});

test("ai-tag-popsg: normal add stamps Date.now when tagged > 0 and nextOffset is not 0", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const r = merge(POPSG, structuredClone(TAG_PREV), structuredClone(TAG_BATCH));
  assert.deepStrictEqual(r, { pass_last_tagged_at: 1_700_000_000_000, ...TAG_NORMAL });
  assert.deepStrictEqual(Object.keys(r), ["pass_last_tagged_at", ...TAG_KEYS]);
});

test("ai-tag-popsg: nextOffset 0 sets pass_last_tagged_at to 0 even when tagged > 0", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const r = merge(POPSG, structuredClone(TAG_PREV), { ...TAG_BATCH, nextOffset: 0 });
  assert.deepStrictEqual(r, { pass_last_tagged_at: 0, ...TAG_NORMAL });
});

test("ai-tag-popsg: nothing tagged carries the previous pass_last_tagged_at over", () => {
  assert.deepStrictEqual(merge(POPSG, { pass_last_tagged_at: 1234 }, { nextOffset: 5 }), { pass_last_tagged_at: 1234, ...EMPTY_TAG });
});

test("ai-tag-popsg: missing previous pass_last_tagged_at becomes 0 when nothing tagged", () => {
  assert.deepStrictEqual(merge(POPSG, {}, { nextOffset: 5 }), { pass_last_tagged_at: 0, ...EMPTY_TAG });
});

test("ai-tag-popsg: null previous pass_last_tagged_at becomes 0", () => {
  assert.deepStrictEqual(merge(POPSG, { pass_last_tagged_at: null }, { nextOffset: 5 }), { pass_last_tagged_at: 0, ...EMPTY_TAG });
});

test("ai-tag-popsg: zero batch counts keep prev counts and pass_last_tagged_at survives", () => {
  const r = merge(POPSG, { ...TAG_PREV, pass_last_tagged_at: 1234 }, { tagged: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total_count: 0, nextOffset: 5 });
  assert.deepStrictEqual(r, { pass_last_tagged_at: 1234, ...TAG_PREV });
});

test("ai-tag-popsg: total is supplied late and an already-set total wins", () => {
  assert.deepStrictEqual(merge(POPSG, { total: 0 }, { total_count: 7 }), { pass_last_tagged_at: 0, ...EMPTY_TAG, total: 7 });
  assert.deepStrictEqual(merge(POPSG, { total: 100 }, { total_count: 7 }), { pass_last_tagged_at: 0, ...EMPTY_TAG, total: 100 });
});

test("ai-tag-popsg: object failure samples are stamped, sample lists keep the newest 200", () => {
  const r = merge(POPSG, { failure_samples: ids("p", 200), skip_samples: ids("s", 200) }, { failure_samples: [{ a: 1 }], skip_samples: ["t0"] });
  // No counts on either side, so seen = 0 and batch_size = 0 for the object sample.
  assertWindow(r.failure_samples, 200, "p1", { a: 1, seen: 0, batch_size: 0 });
  assertWindow(r.skip_samples, 200, "s1", "t0");
  assert.deepStrictEqual({ ...r, failure_samples: [], skip_samples: [] }, { pass_last_tagged_at: 0, ...EMPTY_TAG });
});

// ai-tag-parallel adds catch_up_started only when the batch or prev has it truthy.
const PARALLEL = "ai-tag-parallel";

test("ai-tag-parallel: catch_up_started from the batch is stored first in key order", () => {
  const r = merge(PARALLEL, {}, { catch_up_started: true });
  assert.deepStrictEqual(r, { catch_up_started: true, ...EMPTY_TAG });
  assert.deepStrictEqual(Object.keys(r), ["catch_up_started", ...TAG_KEYS]);
});

test("ai-tag-parallel: catch_up_started from prev survives a batch without it", () => {
  assert.deepStrictEqual(merge(PARALLEL, { catch_up_started: true }, {}), { catch_up_started: true, ...EMPTY_TAG });
});

test("ai-tag-parallel: catch_up_started false on both sides adds no key", () => {
  assert.deepStrictEqual(merge(PARALLEL, {}, { catch_up_started: false }), EMPTY_TAG);
});

test("ai-tag-untagged: catch_up_started is not stored for other ai-tag labels", () => {
  assert.deepStrictEqual(merge("ai-tag-untagged", {}, { catch_up_started: true }), EMPTY_TAG);
});

// ── ai-tag-group-profiles (failure samples keep 200; no skip list) ──

const GP = "ai-tag-group-profiles";
const GP_KEYS = ["profiled", "skipped", "failed", "visual_analysis_unavailable", "image_unusable", "total", "failure_samples"];
const GP_EMPTY = { profiled: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total: 0, failure_samples: [] };

test(`${GP}: empty start gives all-zero counts and no skip list`, () => {
  const r = merge(GP, {}, {});
  assert.deepStrictEqual(r, GP_EMPTY);
  assert.deepStrictEqual(Object.keys(r), GP_KEYS);
});

test(`${GP}: normal add sums counts, keeps prev total, stamps seen and batch_size`, () => {
  const r = merge(
    GP,
    { profiled: 1, skipped: 2, failed: 3, visual_analysis_unavailable: 4, image_unusable: 5, total: 6, failure_samples: [] },
    { profiled: 10, skipped: 20, failed: 30, visual_analysis_unavailable: 40, image_unusable: 50, total_count: 60, failure_samples: [{ e: 1 }], skip_samples: ["x"] },
  );
  // seen = 1 + 2 + 3 + (10 + 20 + 30) = 66; batch_size = 60; batch skip_samples are dropped
  assert.deepStrictEqual(r, { profiled: 11, skipped: 22, failed: 33, visual_analysis_unavailable: 44, image_unusable: 55, total: 6, failure_samples: [{ e: 1, seen: 66, batch_size: 60 }] });
  assert.deepStrictEqual(Object.keys(r), GP_KEYS);
});

test(`${GP}: missing numbers count as 0 and non-array samples are ignored`, () => {
  assert.deepStrictEqual(merge(GP, { profiled: 5 }, { failed: 2, failure_samples: 7 }), { ...GP_EMPTY, profiled: 5, failed: 2 });
});

test(`${GP}: zero batch counts keep prev values, prev zero takes batch values`, () => {
  const prev = { profiled: 10, skipped: 20, failed: 30, visual_analysis_unavailable: 40, image_unusable: 50, total: 60, failure_samples: [] };
  assert.deepStrictEqual(merge(GP, prev, { profiled: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total_count: 0 }), prev);
  assert.deepStrictEqual(merge(GP, {}, { profiled: 5, total_count: 7 }), { ...GP_EMPTY, profiled: 5, total: 7 });
});

test(`${GP}: total is supplied late, an already-set total wins`, () => {
  assert.deepStrictEqual(merge(GP, { total: 0 }, { total_count: 7 }), { ...GP_EMPTY, total: 7 });
  assert.deepStrictEqual(merge(GP, { total: 6 }, { total_count: 60 }), { ...GP_EMPTY, total: 6 });
});

test(`${GP}: object failure samples are stamped, other samples untouched, list keeps newest 200`, () => {
  const r = merge(GP, { profiled: 1, skipped: 1, failed: 1, failure_samples: ids("p", 200) }, { profiled: 1, skipped: 1, failed: 1, failure_samples: [{ a: 1 }, "s"] });
  // seen = 1 + 1 + 1 + (1 + 1 + 1) = 6; batch_size = 3 ; 200 + 2 entries -> first two dropped
  assertWindow(r.failure_samples, 200, "p2", "s");
  assert.deepStrictEqual((r.failure_samples as unknown[]).at(-2), { a: 1, seen: 6, batch_size: 3 });
  assert.deepStrictEqual({ ...r, failure_samples: [] }, { profiled: 2, skipped: 2, failed: 2, visual_analysis_unavailable: 0, image_unusable: 0, total: 0, failure_samples: [] });
});

// ── ai-tag-bakeoff (failure samples keep 100; no skip list) ──

const BAKE = "ai-tag-bakeoff";
const BAKE_EMPTY = { evaluated: 0, failed: 0, total: 0, failure_samples: [] };

test(`${BAKE}: empty start gives zeros and an empty failure list`, () => {
  const r = merge(BAKE, {}, {});
  assert.deepStrictEqual(r, BAKE_EMPTY);
  assert.deepStrictEqual(Object.keys(r), ["evaluated", "failed", "total", "failure_samples"]);
});

test(`${BAKE}: normal add sums counts, keeps prev total, stamps seen and batch_size`, () => {
  const r = merge(BAKE, { evaluated: 1, failed: 2, total: 3, failure_samples: [] }, { evaluated: 10, failed: 20, total_count: 30, failure_samples: [{ e: 1 }] });
  // seen = 1 + 2 + (10 + 20) = 33; batch_size = 30
  assert.deepStrictEqual(r, { evaluated: 11, failed: 22, total: 3, failure_samples: [{ e: 1, seen: 33, batch_size: 30 }] });
  assert.deepStrictEqual(Object.keys(r), ["evaluated", "failed", "total", "failure_samples"]);
});

test(`${BAKE}: missing numbers count as 0 and non-array samples are ignored`, () => {
  assert.deepStrictEqual(merge(BAKE, { evaluated: 5, failure_samples: "x" }, { failed: 2 }), { ...BAKE_EMPTY, evaluated: 5, failed: 2 });
});

test(`${BAKE}: zero batch counts keep prev values, prev zero takes batch values`, () => {
  const prev = { evaluated: 10, failed: 20, total: 30, failure_samples: [] };
  assert.deepStrictEqual(merge(BAKE, prev, { evaluated: 0, failed: 0, total_count: 0 }), prev);
  assert.deepStrictEqual(merge(BAKE, { evaluated: 0, failed: 0, total: 0 }, { evaluated: 5, failed: 6, total_count: 7 }), { evaluated: 5, failed: 6, total: 7, failure_samples: [] });
});

test(`${BAKE}: total is supplied late, an already-set total wins`, () => {
  assert.deepStrictEqual(merge(BAKE, { total: 0 }, { total_count: 7 }), { ...BAKE_EMPTY, total: 7 });
  assert.deepStrictEqual(merge(BAKE, { total: 100 }, { total_count: 7 }), { ...BAKE_EMPTY, total: 100 });
});

test(`${BAKE}: failure samples stamped and list keeps newest 100 when one goes over`, () => {
  const r = merge(BAKE, { failure_samples: ids("p", 100) }, { failure_samples: [{ a: 1 }] });
  // prev counts are 0; batch_size = 0 (no evaluated/failed in batch) so seen = 0
  assertWindow(r.failure_samples, 100, "p1", { a: 1, seen: 0, batch_size: 0 });
});

// ── rebuild-style-groups ──

const RS = "rebuild-style-groups";
const RS_KEYS = ["rows_examined", "rows_written", "rebuild_counts_exact", "groups", "groups_added", "assigned", "cleared", "groups_deleted", "total_groups_before_delete", "total_processed", "total_assets", "counts_processed", "primaries_processed", "finalize_total_groups", "stage", "substage"];
const RS_EMPTY = { rows_examined: undefined, rows_written: undefined, rebuild_counts_exact: undefined, groups: 0, groups_added: 0, assigned: 0, cleared: 0, groups_deleted: 0, total_groups_before_delete: 0, total_processed: 0, total_assets: 0, counts_processed: 0, primaries_processed: 0, finalize_total_groups: 0, stage: undefined, substage: undefined };

test(`${RS}: empty start stores every key, row counts and stages undefined`, () => {
  const r = merge(RS, {}, {});
  assert.deepStrictEqual(r, RS_EMPTY);
  assert.deepStrictEqual(Object.keys(r), RS_KEYS);
});

test(`${RS}: non-rebuild stage sums counts, maxes totals, takes batch stage and sub, keeps prev row counts`, () => {
  const prev = { groups: 1, groups_added: 1, assigned: 2, cleared: 3, groups_deleted: 4, total_groups_before_delete: 5, total_processed: 6, total_assets: 7, counts_processed: 8, primaries_processed: 9, finalize_total_groups: 10, rows_examined: 11, rows_written: 12, rebuild_counts_exact: true, stage: "prev_stage", substage: "prev_sub" };
  const r = merge(RS, prev, { stage: "other", sub: "batch_sub", groups_created: 20, groups_added: 5, assets_assigned: 30, cleared_assets: 40, groups_deleted: 50, total_groups_before_delete: 60, total_processed: 70, total_assets: 80, counts_processed: 90, primaries_processed: 100, finalize_total_groups: 110, rows_examined: 999 });
  assert.deepStrictEqual(r, {
    rows_examined: 11, rows_written: 12, rebuild_counts_exact: true,
    groups: 21, groups_added: 6, assigned: 32, cleared: 43, groups_deleted: 54,
    total_groups_before_delete: 60, total_processed: 70, total_assets: 80,
    counts_processed: 90, primaries_processed: 100, finalize_total_groups: 110,
    stage: "other", substage: "batch_sub",
  });
  assert.deepStrictEqual(Object.keys(r), RS_KEYS);
});

test(`${RS}: a larger prev max value is kept`, () => {
  assert.deepStrictEqual(merge(RS, { total_processed: 90 }, { total_processed: 70 }), { ...RS_EMPTY, total_processed: 90 });
});

test(`${RS}: missing numbers count as 0 and zero keeps prev values`, () => {
  assert.deepStrictEqual(merge(RS, { groups: 3, groups_added: 1 }, { assets_assigned: 4 }), { ...RS_EMPTY, groups: 3, groups_added: 1, assigned: 4 });
  assert.deepStrictEqual(merge(RS, { groups: 5, groups_added: 0, total_processed: 0 }, { groups_created: 0, total_processed: 0 }), { ...RS_EMPTY, groups: 5 });
  assert.deepStrictEqual(merge(RS, { groups: 0, cleared: 4 }, { groups_created: 3, groups_added: 3, cleared_assets: 0 }), { ...RS_EMPTY, groups: 3, groups_added: 3, cleared: 4 });
});

test(`${RS}: stage falls back to prev, substage prefers sub then substage then prev`, () => {
  assert.deepStrictEqual(merge(RS, { stage: "p", substage: "q" }, { substage: "r" }), { ...RS_EMPTY, stage: "p", substage: "r" });
  assert.deepStrictEqual(merge(RS, { stage: "p", substage: "q" }, { sub: "", substage: "r", stage: "" }), { ...RS_EMPTY, stage: "p", substage: "r" });
  assert.deepStrictEqual(merge(RS, { stage: "p", substage: "q" }, {}), { ...RS_EMPTY, stage: "p", substage: "q" });
});

test(`${RS}: a batch with ok false adds no counts but still updates stage and substage`, () => {
  const prev = { groups: 1, groups_added: 0, stage: "a", substage: "b", total_processed: 4, rows_examined: 5, rows_written: 6, rebuild_counts_exact: true };
  const r = merge(RS, prev, { ok: false, stage: "rebuild_assets", sub: "s2", groups_created: 9, rows_examined: 3, assets_assigned: 2, assets_ungrouped: 1, rebuild_counts_exact: true, total_processed: 2 });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: 5, rows_written: 6, rebuild_counts_exact: true, groups: 1, total_processed: 4, stage: "rebuild_assets", substage: "s2" });
});

test(`${RS}: fresh prefix with exact batch and matching total_processed stores exact row counts`, () => {
  const r = merge(RS, {}, { stage: "rebuild_assets", sub: "sx", groups_created: 2, groups_added: 0, assets_assigned: 3, rows_examined: 12, assets_ungrouped: 13, rebuild_counts_exact: true, total_processed: 12 });
  // examined = 12; written = 3 + 13 = 16; total_processed 12 equals examined
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: 12, rows_written: 16, rebuild_counts_exact: true, groups: 2, assigned: 3, total_processed: 12, stage: "rebuild_assets", substage: "sx" });
});

test(`${RS}: fresh prefix with total_processed mismatch stores null counts`, () => {
  const r = merge(RS, {}, { stage: "rebuild_assets", rows_examined: 12, assets_assigned: 3, assets_ungrouped: 13, rebuild_counts_exact: true, total_processed: 7 });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: null, rows_written: null, rebuild_counts_exact: false, assigned: 3, total_processed: 7, stage: "rebuild_assets" });
});

test(`${RS}: fresh prefix with a batch that is not exact stores null counts`, () => {
  const r = merge(RS, {}, { stage: "rebuild_assets", rows_examined: 10, assets_assigned: 3, assets_ungrouped: 2, rebuild_counts_exact: false, total_processed: 15 });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: null, rows_written: null, rebuild_counts_exact: false, assigned: 3, total_processed: 15, stage: "rebuild_assets" });
});

test(`${RS}: exact prefix adds to prev counts when total_processed matches the new sum`, () => {
  const prev = { rows_examined: 100, rows_written: 50, rebuild_counts_exact: true, total_processed: 40 };
  // examined = 100 + 10 = 110; written = 50 + 3 + 2 = 55
  const r = merge(RS, prev, { stage: "rebuild_assets", rows_examined: 10, assets_assigned: 3, assets_ungrouped: 2, rebuild_counts_exact: true, total_processed: 110 });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: 110, rows_written: 55, rebuild_counts_exact: true, assigned: 3, total_processed: 110, stage: "rebuild_assets" });
});

test(`${RS}: exact prefix with total_processed mismatch stores null counts`, () => {
  const prev = { rows_examined: 100, rows_written: 50, rebuild_counts_exact: true, total_processed: 40 };
  const r = merge(RS, prev, { stage: "rebuild_assets", rows_examined: 10, assets_assigned: 3, assets_ungrouped: 2, rebuild_counts_exact: true, total_processed: 109 });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: null, rows_written: null, rebuild_counts_exact: false, assigned: 3, total_processed: 109, stage: "rebuild_assets" });
});

test(`${RS}: legacy prefix (prev total_processed without exact counts) stores null counts`, () => {
  const r = merge(RS, { total_processed: 40 }, { stage: "rebuild_assets", rows_examined: 10, assets_assigned: 3, assets_ungrouped: 2, rebuild_counts_exact: true, total_processed: 50 });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: null, rows_written: null, rebuild_counts_exact: false, assigned: 3, total_processed: 50, stage: "rebuild_assets" });
});

test(`${RS}: non-rebuild stage carries previous row counts and ignores batch row counts`, () => {
  const r = merge(RS, { rows_examined: 100, rows_written: 50, rebuild_counts_exact: true }, { stage: "other", sub: "z", rows_examined: 999, rebuild_counts_exact: false });
  assert.deepStrictEqual(r, { ...RS_EMPTY, rows_examined: 100, rows_written: 50, rebuild_counts_exact: true, stage: "other", substage: "z" });
});

test(`${RS}: the closing message separates created from refreshed groups`, () => {
  const run = [
    { stage: "rebuild_assets", groups_created: 100, groups_added: 0, assets_assigned: 0 },
    { stage: "rebuild_assets", groups_created: 40, groups_added: 3, assets_assigned: 7 },
    { stage: "finalize_stats", counts_processed: 100 },
  ].reduce<Record<string, unknown>>((saved, batch) => merge(RS, saved, batch), {});
  assert.match(buildResultMessage(RS, run), /^Created 3 style groups, refreshed existing ones 137 times, assigned 7 assets\./);
  const none = merge(RS, {}, { stage: "rebuild_assets", groups_created: 13140, groups_added: 0 });
  assert.match(buildResultMessage(RS, none), /^Created 0 style groups, refreshed existing ones 13140 times,/);
});

test(`${RS}: when the created part is unknown for any batch, the message does not claim it`, () => {
  const known = { stage: "rebuild_assets", groups_created: 5, groups_added: 5 };
  const unknown = { stage: "rebuild_assets", groups_created: 5 };
  for (const batches of [[known, unknown], [unknown, known]]) {
    const run = batches.reduce<Record<string, unknown>>((saved, batch) => merge(RS, saved, batch), {});
    assert.equal(run.groups_added, null);
    assert.match(buildResultMessage(RS, run), /^Created or refreshed 10 style groups, /);
  }
  // A run that began under an older version saved no created part.
  assert.equal(merge(RS, { groups: 3 }, known).groups_added, null);
});

// ── reconcile-style-group-stats (stage taken from batch.sub) ──

const RC = "reconcile-style-group-stats";
const RC_EMPTY = { counts_processed: 0, primaries_processed: 0, total_groups: 0, stage: undefined };

test(`${RC}: empty start gives zeros and an undefined stage`, () => {
  const r = merge(RC, {}, {});
  assert.deepStrictEqual(r, RC_EMPTY);
  assert.deepStrictEqual(Object.keys(r), ["counts_processed", "primaries_processed", "total_groups", "stage"]);
});

test(`${RC}: adds up the pages, keeps the larger total and takes the batch sub as stage`, () => {
  const prev = { counts_processed: 5, primaries_processed: 6, total_groups: 7, stage: "old" };
  assert.deepStrictEqual(merge(RC, prev, { counts_processed: 1, primaries_processed: 2, total_groups: 3, sub: "new" }), { counts_processed: 6, primaries_processed: 8, total_groups: 7, stage: "new" });
  assert.deepStrictEqual(merge(RC, prev, { counts_processed: 8, primaries_processed: 9, total_groups: 10, sub: "new" }), { counts_processed: 13, primaries_processed: 15, total_groups: 10, stage: "new" });
});

test(`${RC}: missing values count as 0 and an empty or missing sub keeps prev stage`, () => {
  assert.deepStrictEqual(merge(RC, { stage: "keep" }, { total_groups: 4 }), { ...RC_EMPTY, total_groups: 4, stage: "keep" });
  assert.deepStrictEqual(merge(RC, { counts_processed: 5 }, { counts_processed: 0, sub: "" }), { ...RC_EMPTY, counts_processed: 5 });
});

// ── erp-enrichment (total takes the max, retry page size is latest-wins with ??) ──

const EE = "erp-enrichment";
const EE_EMPTY = { updated: 0, total: 0, assets_updated: 0, groups_updated: 0, retry_page_size: undefined };

test(`${EE}: empty start gives zeros and an undefined retry page size`, () => {
  const r = merge(EE, {}, {});
  assert.deepStrictEqual(r, EE_EMPTY);
  assert.deepStrictEqual(Object.keys(r), ["updated", "total", "assets_updated", "groups_updated", "retry_page_size"]);
});

test(`${EE}: normal add sums updates, maxes total, takes batch retry page size`, () => {
  const r = merge(EE, { updated: 1, total: 50, assets_updated: 2, groups_updated: 3, retry_page_size: 100 }, { updated: 4, total: 40, assets_updated: 5, groups_updated: 6, retry_page_size: 50 });
  assert.deepStrictEqual(r, { updated: 5, total: 50, assets_updated: 7, groups_updated: 9, retry_page_size: 50 });
});

test(`${EE}: missing values count as 0 and retry page size stays undefined when neither side has it`, () => {
  assert.deepStrictEqual(merge(EE, { updated: 3 }, { total: 8 }), { ...EE_EMPTY, updated: 3, total: 8 });
});

test(`${EE}: zero retry page size is kept, null retry page size falls back to prev`, () => {
  assert.deepStrictEqual(merge(EE, { retry_page_size: 100, total: 5 }, { retry_page_size: 0, total: 0 }), { ...EE_EMPTY, total: 5, retry_page_size: 0 });
  assert.deepStrictEqual(merge(EE, { retry_page_size: 100 }, { retry_page_size: null }), { ...EE_EMPTY, retry_page_size: 100 });
  assert.deepStrictEqual(merge(EE, { retry_page_size: null }, {}), { ...EE_EMPTY, retry_page_size: null });
});

// ── erp-classify (total ADDS, unlike erp-enrichment) ──

const EC = "erp-classify";
const EC_EMPTY = { classified: 0, failed: 0, skipped_unclassifiable: 0, total: 0 };

test(`${EC}: empty start gives all zeros`, () => {
  const r = merge(EC, {}, {});
  assert.deepStrictEqual(r, EC_EMPTY);
  assert.deepStrictEqual(Object.keys(r), ["classified", "failed", "skipped_unclassifiable", "total"]);
});

test(`${EC}: normal add sums every field including total (40 + 50 = 90)`, () => {
  const r = merge(EC, { classified: 1, failed: 2, skipped_unclassifiable: 3, total: 40 }, { classified: 4, failed: 5, skipped_unclassifiable: 6, total: 50 });
  assert.deepStrictEqual(r, { classified: 5, failed: 7, skipped_unclassifiable: 9, total: 90 });
});

test(`${EC}: missing and null values count as 0, zero keeps prev`, () => {
  assert.deepStrictEqual(merge(EC, { classified: 2 }, { total: 3 }), { classified: 2, failed: 0, skipped_unclassifiable: 0, total: 3 });
  assert.deepStrictEqual(merge(EC, { total: 10, classified: 1 }, { classified: 0, total: null }), { classified: 1, failed: 0, skipped_unclassifiable: 0, total: 10 });
  assert.deepStrictEqual(merge(EC, {}, { failed: 4 }), { classified: 0, failed: 4, skipped_unclassifiable: 0, total: 0 });
});

// ── shorten-item-descriptions (failure samples keep 100) ──

const SH = "shorten-item-descriptions";
const SH_EMPTY = { shortened: 0, failed: 0, scanned: 0, failure_samples: [] };

test(`${SH}: empty start gives zeros and an empty failure list`, () => {
  const r = merge(SH, {}, {});
  assert.deepStrictEqual(r, SH_EMPTY);
  assert.deepStrictEqual(Object.keys(r), ["shortened", "failed", "scanned", "failure_samples"]);
});

test(`${SH}: normal add sums counts and stamps seen (1 + 2 + 9 = 12) and batch_size (9)`, () => {
  const r = merge(SH, { shortened: 1, failed: 2, scanned: 3, failure_samples: [{ id: "f1" }] }, { shortened: 4, failed: 5, scanned: 6, failure_samples: [{ e: 1 }] });
  assert.deepStrictEqual(r, { shortened: 5, failed: 7, scanned: 9, failure_samples: [{ id: "f1" }, { e: 1, seen: 12, batch_size: 9 }] });
  assert.deepStrictEqual(Object.keys(r), ["shortened", "failed", "scanned", "failure_samples"]);
});

test(`${SH}: missing numbers count as 0 and a non-array sample list is ignored`, () => {
  assert.deepStrictEqual(merge(SH, { shortened: 2 }, { scanned: 3, failure_samples: "x" }), { shortened: 2, failed: 0, scanned: 3, failure_samples: [] });
});

test(`${SH}: zero batch counts keep prev, prev zero takes batch values`, () => {
  const prev = { shortened: 10, failed: 20, scanned: 30, failure_samples: [] };
  assert.deepStrictEqual(merge(SH, prev, { shortened: 0, failed: 0, scanned: 0 }), prev);
  assert.deepStrictEqual(merge(SH, { shortened: 0, failed: 0, scanned: 0 }, { shortened: 5, failed: 6, scanned: 7 }), { shortened: 5, failed: 6, scanned: 7, failure_samples: [] });
});

test(`${SH}: failure samples keep the newest 100 when one goes over`, () => {
  const r = merge(SH, { failure_samples: ids("p", 100) }, { failure_samples: ["b0"] });
  assertWindow(r.failure_samples, 100, "p1", "b0");
  assert.deepStrictEqual({ ...r, failure_samples: [] }, SH_EMPTY);
});

// ── propagate-group-tags and refresh-group-metadata (shared body; total is prev only) ──

const PR_LABELS = ["propagate-group-tags", "refresh-group-metadata"];
const PR_EMPTY = { refreshed: 0, unchanged: 0, failed: 0, total: 0, failure_samples: [] };

for (const key of PR_LABELS) {
  test(`${key}: empty start gives zeros and an empty failure list, no deprecation keys`, () => {
    const r = merge(key, {}, {});
    assert.deepStrictEqual(r, PR_EMPTY);
    assert.deepStrictEqual(Object.keys(r), ["refreshed", "unchanged", "failed", "total", "failure_samples"]);
  });

  test(`${key}: normal add sums counts, keeps prev total, ignores batch total and total_count`, () => {
    const r = merge(key, { refreshed: 1, unchanged: 2, failed: 3, total: 5, failure_samples: [{ id: "f1" }] }, { refreshed: 4, unchanged: 5, failed: 6, total_count: 99, total: 77, failure_samples: [{ e: 1 }] });
    // seen = 1 + 2 + 3 + (4 + 5 + 6) = 21; batch_size = 15
    assert.deepStrictEqual(r, { refreshed: 5, unchanged: 7, failed: 9, total: 5, failure_samples: [{ id: "f1" }, { e: 1, seen: 21, batch_size: 15 }] });
    assert.deepStrictEqual(Object.keys(r), ["refreshed", "unchanged", "failed", "total", "failure_samples"]);
  });

  test(`${key}: total stays 0 when prev total is missing or 0, even if batch supplies one`, () => {
    assert.deepStrictEqual(merge(key, {}, { total: 9, total_count: 8 }), PR_EMPTY);
    assert.deepStrictEqual(merge(key, { total: 0 }, { total: 9, total_count: 8 }), PR_EMPTY);
  });

  test(`${key}: missing numbers count as 0 and zero keeps prev values`, () => {
    assert.deepStrictEqual(merge(key, { refreshed: 2 }, { unchanged: 3, failure_samples: 7 }), { ...PR_EMPTY, refreshed: 2, unchanged: 3 });
    assert.deepStrictEqual(merge(key, { refreshed: 4 }, { refreshed: 0, failed: 0 }), { ...PR_EMPTY, refreshed: 4 });
  });

  test(`${key}: batch deprecated true adds deprecated and deprecation_notice at the end`, () => {
    const r = merge(key, {}, { deprecated: true, deprecation_notice: "moved" });
    assert.deepStrictEqual(r, { ...PR_EMPTY, deprecated: true, deprecation_notice: "moved" });
    assert.deepStrictEqual(Object.keys(r), ["refreshed", "unchanged", "failed", "total", "failure_samples", "deprecated", "deprecation_notice"]);
  });

  test(`${key}: deprecated true without a notice stores deprecation_notice as undefined`, () => {
    const r = merge(key, {}, { deprecated: true });
    assert.deepStrictEqual(r, { ...PR_EMPTY, deprecated: true, deprecation_notice: undefined });
    assert.deepStrictEqual(Object.keys(r).slice(-2), ["deprecated", "deprecation_notice"]);
  });

  test(`${key}: deprecated false adds no deprecation keys, and prev deprecation is not carried over`, () => {
    assert.deepStrictEqual(merge(key, {}, { deprecated: false, deprecation_notice: "n" }), PR_EMPTY);
    assert.deepStrictEqual(merge(key, { deprecated: true, deprecation_notice: "old" }, {}), PR_EMPTY);
  });

  test(`${key}: failure samples keep the newest 200 when one goes over`, () => {
    const r = merge(key, { failure_samples: ids("p", 200) }, { failure_samples: ["b0"] });
    assertWindow(r.failure_samples, 200, "p1", "b0");
    assert.deepStrictEqual({ ...r, failure_samples: [] }, PR_EMPTY);
  });
}

// ── cleanup-mega-group-tags ──

const CM = "cleanup-mega-group-tags";

test(`${CM}: empty start gives four zero counts`, () => {
  const r = merge(CM, {}, {});
  assert.deepStrictEqual(r, { groups_processed: 0, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 });
  assert.deepStrictEqual(Object.keys(r), ["groups_processed", "tags_deleted", "characters_deleted", "metadata_cleared"]);
});

test(`${CM}: normal add sums each of the four counts`, () => {
  const r = merge(CM, { groups_processed: 1, tags_deleted: 2, characters_deleted: 3, metadata_cleared: 4 }, { groups_processed: 5, tags_deleted: 6, characters_deleted: 7, metadata_cleared: 8 });
  assert.deepStrictEqual(r, { groups_processed: 6, tags_deleted: 8, characters_deleted: 10, metadata_cleared: 12 });
});

test(`${CM}: missing counts are 0 and zero keeps prev`, () => {
  assert.deepStrictEqual(merge(CM, { tags_deleted: 2 }, { metadata_cleared: 3 }), { groups_processed: 0, tags_deleted: 2, characters_deleted: 0, metadata_cleared: 3 });
  assert.deepStrictEqual(merge(CM, { groups_processed: 4 }, { groups_processed: 0 }), { groups_processed: 4, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 });
});

// ── relink-orphaned-assets ──

const RL = "relink-orphaned-assets";

test(`${RL}: empty start gives two zero counts`, () => {
  const r = merge(RL, {}, {});
  assert.deepStrictEqual(r, { relinked: 0, errors: 0 });
  assert.deepStrictEqual(Object.keys(r), ["relinked", "errors"]);
});

test(`${RL}: normal add sums relinked and errors`, () => {
  assert.deepStrictEqual(merge(RL, { relinked: 1, errors: 2 }, { relinked: 3, errors: 4 }), { relinked: 4, errors: 6 });
});

test(`${RL}: missing counts are 0 and zero keeps prev`, () => {
  assert.deepStrictEqual(merge(RL, { relinked: 4, errors: 7 }, { relinked: 0, errors: 0 }), { relinked: 4, errors: 7 });
  assert.deepStrictEqual(merge(RL, { relinked: 5 }, {}), { relinked: 5, errors: 0 });
});

// ── tag-popsg-files (failure samples keep 100) ──

const TP = "tag-popsg-files";
const TP_KEYS = ["processed", "tags_written", "failed", "licensor_present", "licensor_unmatched", "property_present", "property_unmatched", "consensus_folders", "consensus_relationships", "failure_samples"];
const TP_EMPTY = { processed: 0, tags_written: 0, failed: 0, licensor_present: 0, licensor_unmatched: 0, property_present: 0, property_unmatched: 0, consensus_folders: 0, consensus_relationships: 0, failure_samples: [] };

test(`${TP}: empty start gives zeros and an empty failure list`, () => {
  const r = merge(TP, {}, {});
  assert.deepStrictEqual(r, TP_EMPTY);
  assert.deepStrictEqual(Object.keys(r), TP_KEYS);
});

test(`${TP}: normal add sums all nine counts and stamps failure samples`, () => {
  const prev = { processed: 1, tags_written: 2, failed: 3, licensor_present: 4, licensor_unmatched: 5, property_present: 6, property_unmatched: 7, consensus_folders: 8, consensus_relationships: 9, failure_samples: [{ id: "f1" }] };
  const batch = { processed: 10, tags_written: 11, failed: 12, licensor_present: 13, licensor_unmatched: 14, property_present: 15, property_unmatched: 16, consensus_folders: 17, consensus_relationships: 18, failure_samples: [{ e: 1 }] };
  const r = merge(TP, prev, batch);
  // seen = 1 + 3 + (10 + 12) = 26; batch_size = 22
  assert.deepStrictEqual(r, {
    processed: 11, tags_written: 13, failed: 15, licensor_present: 17, licensor_unmatched: 19,
    property_present: 21, property_unmatched: 23, consensus_folders: 25, consensus_relationships: 27,
    failure_samples: [{ id: "f1" }, { e: 1, seen: 26, batch_size: 22 }],
  });
  assert.deepStrictEqual(Object.keys(r), TP_KEYS);
});

test(`${TP}: missing counts are 0 and zero keeps prev`, () => {
  assert.deepStrictEqual(merge(TP, { processed: 5, licensor_unmatched: 6 }, { processed: 0, property_present: 2, failure_samples: "x" }), { ...TP_EMPTY, processed: 5, licensor_unmatched: 6, property_present: 2 });
});

test(`${TP}: failure samples keep the newest 100 when one goes over`, () => {
  const r = merge(TP, { failure_samples: ids("p", 100) }, { failure_samples: ["b0"] });
  assertWindow(r.failure_samples, 100, "p1", "b0");
  assert.deepStrictEqual({ ...r, failure_samples: [] }, TP_EMPTY);
});

// ── embed-dam-search (totals use ||, pending and exhausted use ??) ──

const EM = "embed-dam-search";
const EM_KEYS = ["claimed", "embedded", "failed", "stale", "total_documents", "embedded_documents", "pending_documents", "exhausted_documents"];
const EM_EMPTY = { claimed: 0, embedded: 0, failed: 0, stale: 0, total_documents: 0, embedded_documents: 0, pending_documents: 0, exhausted_documents: 0 };

test(`${EM}: empty start gives all zeros`, () => {
  const r = merge(EM, {}, {});
  assert.deepStrictEqual(r, EM_EMPTY);
  assert.deepStrictEqual(Object.keys(r), EM_KEYS);
});

test(`${EM}: normal add sums counts and takes batch document snapshots`, () => {
  const prev = { claimed: 1, embedded: 2, failed: 3, stale: 4, total_documents: 50, embedded_documents: 60, pending_documents: 70, exhausted_documents: 80 };
  const r = merge(EM, prev, { claimed: 5, embedded: 6, failed: 7, stale: 8, total_documents: 500, embedded_documents: 600, pending_documents: 700, exhausted_documents: 800 });
  assert.deepStrictEqual(r, { claimed: 6, embedded: 8, failed: 10, stale: 12, total_documents: 500, embedded_documents: 600, pending_documents: 700, exhausted_documents: 800 });
  assert.deepStrictEqual(Object.keys(r), EM_KEYS);
});

test(`${EM}: missing batch snapshots keep prev totals, missing pending and exhausted become 0`, () => {
  assert.deepStrictEqual(merge(EM, { total_documents: 50, pending_documents: 7 }, {}), { ...EM_EMPTY, total_documents: 50, pending_documents: 7 });
  assert.deepStrictEqual(merge(EM, { pending_documents: null }, {}), EM_EMPTY);
});

test(`${EM}: zero batch snapshots keep prev totals but pending and exhausted take the zero`, () => {
  const prev = { total_documents: 50, embedded_documents: 60, pending_documents: 70, exhausted_documents: 80 };
  assert.deepStrictEqual(merge(EM, prev, { total_documents: 0, embedded_documents: 0, pending_documents: 0, exhausted_documents: 0 }), { ...EM_EMPTY, total_documents: 50, embedded_documents: 60, pending_documents: 0, exhausted_documents: 0 });
});

test(`${EM}: null batch snapshots fall back to prev (totals via ||, pending and exhausted via ??)`, () => {
  assert.deepStrictEqual(merge(EM, { pending_documents: 7, exhausted_documents: 8, total_documents: 9 }, { pending_documents: null, exhausted_documents: null, total_documents: null }), { ...EM_EMPTY, total_documents: 9, pending_documents: 7, exhausted_documents: 8 });
});

// ── rebuild-image-vectors (failure samples keep 100, never stamped; latest-wins status) ──

const RI = "rebuild-image-vectors";
const RI_EMPTY = { stale_found: 0, enqueued: 0, failed: 0, failure_samples: [], image_embed_status: undefined };

test(`${RI}: empty start gives zeros, empty list and undefined status`, () => {
  const r = merge(RI, {}, {});
  assert.deepStrictEqual(r, RI_EMPTY);
  assert.deepStrictEqual(Object.keys(r), ["stale_found", "enqueued", "failed", "failure_samples", "image_embed_status"]);
});

test(`${RI}: normal add sums counts, appends samples unstamped, takes batch status`, () => {
  const r = merge(RI, { stale_found: 1, enqueued: 2, failed: 3, failure_samples: [{ id: "f1" }], image_embed_status: { a: 1 } }, { stale_found: 4, enqueued: 5, failed: 6, failure_samples: ["b1", { x: 2 }], image_embed_status: { b: 2 } });
  assert.deepStrictEqual(r, { stale_found: 5, enqueued: 7, failed: 9, failure_samples: [{ id: "f1" }, "b1", { x: 2 }], image_embed_status: { b: 2 } });
});

test(`${RI}: missing counts are 0, non-array samples ignored, null status keeps prev`, () => {
  assert.deepStrictEqual(merge(RI, { enqueued: 4, image_embed_status: { a: 1 } }, { stale_found: 1, failure_samples: 7, image_embed_status: null }), { stale_found: 1, enqueued: 4, failed: 0, failure_samples: [], image_embed_status: { a: 1 } });
  assert.deepStrictEqual(merge(RI, { enqueued: 4 }, { stale_found: 1 }), { ...RI_EMPTY, stale_found: 1, enqueued: 4 });
});

test(`${RI}: an empty-object batch status replaces prev (only nullish falls back)`, () => {
  assert.deepStrictEqual(merge(RI, { image_embed_status: { a: 1 } }, { image_embed_status: {} }), { ...RI_EMPTY, image_embed_status: {} });
});

test(`${RI}: zero counts keep prev values`, () => {
  assert.deepStrictEqual(merge(RI, { stale_found: 4, enqueued: 5 }, { stale_found: 0, enqueued: 0, failed: 0 }), { ...RI_EMPTY, stale_found: 4, enqueued: 5 });
});

test(`${RI}: failure samples keep the newest 100 when one goes over, batch objects are not stamped`, () => {
  const r = merge(RI, { failure_samples: ids("p", 100) }, { failure_samples: [{ x: 2 }] });
  assertWindow(r.failure_samples, 100, "p1", { x: 2 });
  assert.deepStrictEqual({ ...r, failure_samples: [] }, RI_EMPTY);
});

// ── rich-pdf-extract (yield_tick dropped from both sides; batch_waiting reset to 0) ──

const RP = "rich-pdf-extract";

test(`${RP}: empty start adds only batch_waiting 0 after the batch keys`, () => {
  const r = merge(RP, {}, {});
  assert.deepStrictEqual(r, { ok: true, done: false, batch_waiting: 0 });
  assert.deepStrictEqual(Object.keys(r), ["ok", "done", "batch_waiting"]);
});

test(`${RP}: normal merge drops yield_tick on both sides and keeps prev and batch keys`, () => {
  const r = merge(RP, { a: 1, b: 2, yield_tick: true, batch_waiting: 5 }, { c: 3, yield_tick: true, batch_waiting: 7 });
  assert.deepStrictEqual(r, { a: 1, b: 2, batch_waiting: 7, ok: true, done: false, c: 3 });
  assert.deepStrictEqual(Object.keys(r), ["a", "b", "batch_waiting", "ok", "done", "c"]);
});

test(`${RP}: prev batch_waiting is reset to 0 when the batch omits it`, () => {
  assert.deepStrictEqual(merge(RP, { batch_waiting: 5, a: 1 }, {}), { a: 1, batch_waiting: 0, ok: true, done: false });
  assert.deepStrictEqual(merge(RP, {}, { batch_waiting: null }), { ok: true, done: false, batch_waiting: 0 });
});

test(`${RP}: batch yield_tick, true or false, is never stored`, () => {
  assert.deepStrictEqual(merge(RP, {}, { yield_tick: true }), { ok: true, done: false, batch_waiting: 0 });
  assert.deepStrictEqual(merge(RP, {}, { yield_tick: false, batch_waiting: 3, nextOffset: 0 }), { ok: true, done: false, batch_waiting: 3, nextOffset: 0 });
});

// ── default branch: unknown job keys and the bare ai-tag-single prefix (no dash) ──

test("some-unknown-job: empty start stores only the batch fields", () => {
  assert.deepStrictEqual(merge("some-unknown-job", {}, {}), { ok: true, done: false });
});

test("some-unknown-job: default spread lets batch values overwrite prev, keeps prev-only keys", () => {
  const r = merge("some-unknown-job", { a: 1, b: 2, yield_tick: true }, { b: 3, yield_tick: true });
  assert.deepStrictEqual(r, { a: 1, b: 3, yield_tick: true, ok: true, done: false });
  assert.deepStrictEqual(Object.keys(r), ["a", "b", "yield_tick", "ok", "done"]);
});

test("some-unknown-job: an undefined batch value overwrites prev with undefined", () => {
  assert.deepStrictEqual(merge("some-unknown-job", { a: 1 }, { a: undefined }), { a: undefined, ok: true, done: false });
});

test("ai-tag-single (no dash, no uuid) is not normalized and uses the default spread", () => {
  assert.deepStrictEqual(merge("ai-tag-single", {}, { tagged: 3 }), { ok: true, done: false, tagged: 3 });
});

// ── no input is mutated, for every case label ──

const ALL_LABELS = [...TAG_LABELS, POPSG, GP, BAKE, RS, RC, EE, EC, SH, ...PR_LABELS, CM, RL, TP, EM, RI, RP, "some-unknown-job"];

for (const key of ALL_LABELS) {
  test(`${key}: prev and batch are not mutated`, () => {
    const prev = { tagged: 1, failed: 1, total: 1, groups: 1, rows_examined: 1, rows_written: 1, rebuild_counts_exact: true, total_processed: 1, retry_page_size: 1, batch_waiting: 1, yield_tick: true, image_embed_status: { a: 1 }, failure_samples: [{ id: "f1" }], skip_samples: ["s1"] };
    const batch = batchOf({ tagged: 2, failed: 2, total_count: 2, stage: "rebuild_assets", sub: "x", groups_created: 2, rows_examined: 2, assets_assigned: 1, assets_ungrouped: 1, rebuild_counts_exact: true, total_processed: 2, retry_page_size: 2, batch_waiting: 2, yield_tick: true, deprecated: true, deprecation_notice: "n", image_embed_status: { b: 2 }, failure_samples: [{ e: 1 }], skip_samples: ["s2"] });
    const prevBefore = structuredClone(prev);
    const batchBefore = structuredClone(batch);
    mergeProgress(key, prev, batch);
    assert.deepStrictEqual(prev, prevBefore);
    assert.deepStrictEqual(batch, batchBefore);
  });
}

test("backfill-sku-names: adds up files checked, files updated and groups updated", () => {
  const key = "backfill-sku-names";
  const first = merge(key, {}, { assets_checked: 500, assets_updated: 2, groups_updated: 1, nextOffset: UUID });
  assert.deepStrictEqual(first, { assets_checked: 500, assets_updated: 2, groups_updated: 1 });
  const total = merge(key, first, { assets_checked: 40, assets_updated: 0, groups_updated: 3 });
  assert.deepStrictEqual(total, { assets_checked: 540, assets_updated: 2, groups_updated: 4 });
  assert.equal(buildResultMessage(key, total), "Checked 540 files. Filled in names on 2 files and 4 style groups.");
});
