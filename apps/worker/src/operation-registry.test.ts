/**
 * Every job in the shared list must be complete (#2105). "Backfill SKU Names"
 * had a button and a lane but no handler, and nothing noticed.
 *
 * A job missing a part fails here. Add the part; an exception needs a reason.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { OP_LANES } from "../../../supabase/functions/_shared/operation-policy.js";
import { dispatch } from "./operation-dispatch.js";
import { mergeProgress } from "./operation-progress.js";
import { isValidAutoResumeCursor } from "./operation-retry.js";
import type { OpState } from "./types.js";

const JOBS = Object.keys(OP_LANES);
const ROW = "123e4567-e89b-42d3-a456-426614174000";
const TAGGING = `ai1:2:${ROW}`;

/** Jobs that store only the last batch's own fields. */
const NO_COUNTER_RULE: Record<string, string> = {
  "reprocess-metadata": "stores the last page's counts, not the run's; reported on #2105",
  "sg-embed-search": "one batch that reports the queue; there is nothing to add up",
};

/** The position each job saves after a batch. */
const SAVED_POSITION: Record<string, number | string> = {
  "ai-tag-untagged": TAGGING, "ai-tag-new": TAGGING, "ai-tag-all": TAGGING, "ai-tag-groups": TAGGING, "ai-tag-parallel": TAGGING,
  "ai-tag-group-profiles": ROW, "shorten-item-descriptions": ROW, "reprocess-metadata": ROW, "backfill-sku-names": ROW,
  "erp-enrichment": ROW, "erp-classify": ROW, "ai-tag-popsg": ROW, "rebuild-image-vectors": ROW,
  "tag-popsg-files": ROW, "propagate-group-tags": ROW, "refresh-group-metadata": ROW, "cleanup-mega-group-tags": ROW,
  "relink-orphaned-assets": ROW, "reconcile-style-group-stats": `counts:${ROW}`,
  "ai-tag-bakeoff": 10, "rebuild-style-groups": 10, "rich-pdf-extract": 10, "embed-dam-search": 10, "sg-embed-search": 10,
};

const NOT_LISTED = "saves a text position the resume rule does not list; reported on #2105";
/** Jobs that stay interrupted after their first saved batch until someone starts them again. */
const NO_RESUME_RULE: Record<string, string> = {
  "tag-popsg-files": NOT_LISTED,
  "propagate-group-tags": NOT_LISTED,
  "refresh-group-metadata": NOT_LISTED,
  "cleanup-mega-group-tags": NOT_LISTED,
  "relink-orphaned-assets": NOT_LISTED,
  "reconcile-style-group-stats": NOT_LISTED,
};

/** Also fails when a listed exception no longer applies, so the lists cannot go stale. */
function checkEvery(part: string, exceptions: Record<string, string>, has: (job: string) => boolean): void {
  assert.deepEqual(JOBS.filter(job => !has(job)).sort(), Object.keys(exceptions).sort(), `jobs without ${part}`);
}

test("every job has a handler", async (t) => {
  // Nothing leaves the process: each handler starts, and its first request fails.
  t.mock.method(globalThis, "fetch", async () => { throw new Error("no network in tests"); });
  t.mock.method(console, "log", () => undefined);
  t.mock.method(console, "error", () => undefined);
  const isUnknown = async (job: string) => {
    const result = await dispatch(job, { status: "running", cursor: 0 } as OpState).catch(() => null);
    return result?.error?.startsWith("Unknown operation") ?? false;
  };
  assert.equal(await isUnknown("no-such-job"), true, "the check itself must notice an unknown job");
  const unknown = await Promise.all(JOBS.map(isUnknown));
  assert.deepEqual(JOBS.filter((_, i) => unknown[i]), []);
});

test("every job has a display name", async () => {
  const constants = "../../../supabase/functions/_shared/operation-constants.js";
  const { OP_NAMES } = await import(constants) as { OP_NAMES: Record<string, string> };
  checkEvery("a display name", {}, job => Boolean(OP_NAMES[job]?.trim()));
  assert.deepEqual(Object.keys(OP_NAMES).filter(job => !JOBS.includes(job)), []);
});

test("every job has a counter rule", () => {
  // Without a rule the batch is stored as it came, instructions to the loop included.
  const batch = { ok: true, done: false, yield_tick: true };
  checkEvery("a counter rule", NO_COUNTER_RULE, job => !("yield_tick" in mergeProgress(job, {}, batch)));
});

test("every job can resume from the position it saves", () => {
  assert.deepEqual(Object.keys(SAVED_POSITION).sort(), [...JOBS].sort(), "add the new job's saved position");
  checkEvery("a resume rule", NO_RESUME_RULE, job => isValidAutoResumeCursor(job, SAVED_POSITION[job]));
});
