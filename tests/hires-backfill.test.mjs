import assert from "node:assert/strict";
import test from "node:test";
import { createHiresBackfillSelector, knownDimensions } from "../supabase/functions/_shared/hires-backfill.ts";

const asset = {
  thumbnail_url: "thumb/original-id.jpg", hires_url: null, thumbnail_error: null,
  quick_hash: "hash", width: 600, height: 800,
};

test("only eligible files use slots and each selection returns the stored thumbnail identity", () => {
  const select = createHiresBackfillSelector();
  assert.equal(select(asset, "ignored.ai", false), null);
  for (const overrides of [
    { hires_url: asset.thumbnail_url }, { hires_url: "hires/original-id.jpg" },
    { quick_hash: null }, { height: 799 }, { thumbnail_url: null },
    { thumbnail_error: "no_preview_or_render_failed" },
  ]) {
    assert.equal(select({ ...asset, ...overrides }, "skip", true), null);
  }
  for (let i = 0; i < 10; i++) {
    const path = String(i);
    assert.deepEqual(select(i === 0 ? { ...asset, height: 0 } : asset, path, true), {
      relative_path: path, quick_hash: asset.quick_hash, thumbnail_url: asset.thumbnail_url,
    });
  }
  assert.equal(select(asset, "eleventh", true), null);
  const next = createHiresBackfillSelector();
  for (let i = 0; i < 10; i++) {
    assert.equal(next({ ...asset, hires_url: asset.thumbnail_url }, String(i), true), null);
  }
  assert.equal(next(asset, "eleventh", true).relative_path, "eleventh");
});

test("only complete positive dimensions replace the stored pair", () => {
  assert.deepEqual(knownDimensions(800, 600), { width: 800, height: 600 });
  assert.deepEqual(knownDimensions(800, 0), {});
  assert.deepEqual(knownDimensions(0, 0), {});
});
