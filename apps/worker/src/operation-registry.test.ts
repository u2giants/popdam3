/**
 * Every job in the shared list must be complete (#2105). "Backfill SKU Names"
 * had a button and a lane but no handler, and nothing noticed.
 *
 * A job missing a part fails here. Add the part; an exception needs a reason.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { OPERATIONS } from "../../../supabase/functions/_shared/operation-policy.js";
import { dispatch } from "./operation-dispatch.js";
import { mergeProgress } from "./operation-progress.js";
import { isValidAutoResumeCursor } from "./operation-retry.js";
import type { OpState } from "./types.js";

const JOBS = Object.keys(OPERATIONS);
const ROW = "123e4567-e89b-42d3-a456-426614174000";

/** Jobs that store only the last batch's own fields. */
const NO_COUNTER_RULE: Record<string, string> = {
  "reprocess-metadata": "stores the last page's counts, not the run's; reported on #2105",
  "sg-embed-search": "one batch that reports the queue; there is nothing to add up",
};

/** What each kind of saved position looks like. */
const SAVED_POSITION: Record<string, number | string> = {
  count: 10, row: ROW, tagging: `ai1:2:${ROW}`, "row-or-folder": ROW, "stage-and-row": `counts:${ROW}`,
};

const NOT_LISTED = "the table says it does not continue by itself; reported on #2105";
/** Jobs that stay interrupted after their first saved batch until someone starts them again. */
const NO_RESUME_RULE: Record<string, string> = {
  "tag-popsg-files": NOT_LISTED,
  "propagate-group-tags": NOT_LISTED,
  "refresh-group-metadata": NOT_LISTED,
  "cleanup-mega-group-tags": NOT_LISTED,
  "relink-orphaned-assets": NOT_LISTED,
  "reconcile-style-group-stats": NOT_LISTED,
};

/** `worker` is given only where the worker, on its own, differs from a person pressing Start. */
type ResumeExample = { job: string; position: unknown; params?: Record<string, unknown>; resumes: boolean; worker?: boolean };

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

test("every job has a display name", () => {
  checkEvery("a display name", {}, job => Boolean(OPERATIONS[job].name?.trim()));
});

test("every job has a counter rule", () => {
  // Without a rule the batch is stored as it came, instructions to the loop included.
  const batch = { ok: true, done: false, yield_tick: true };
  checkEvery("a counter rule", NO_COUNTER_RULE, job => !("yield_tick" in mergeProgress(job, {}, batch)));
});

test("every job can resume from the position it saves", () => {
  checkEvery("a resume rule", NO_RESUME_RULE, job => isValidAutoResumeCursor(job, SAVED_POSITION[OPERATIONS[job].position]));
});

test("the worker and the browser agree on what can resume", () => {
  // The browser runs the same examples: src/test/persistent-operation-cursor.test.ts.
  // Read when the test runs: the worker is built from its own folder alone.
  const file = new URL("../../../src/test/fixtures/resume-positions.json", import.meta.url);
  const examples = JSON.parse(readFileSync(file, "utf8")) as ResumeExample[];
  for (const { job, position, params, resumes, worker = resumes } of examples) {
    assert.equal(isValidAutoResumeCursor(job, position, params), worker, `${job} from ${position}`);
  }
});
