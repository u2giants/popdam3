/** Issue 2188: what a stop request does to a running job, and two workers holding the same job. */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { tick } from "./operation-loop.js";
import { iso, world } from "./operation-loop-trace-harness.js";
import { runOperation } from "./operation-run.js";
import { isStopping, requestStop, resetStopForTests, sleepUnlessStopping } from "./shutdown.js";
import type { OpState } from "./types.js";
import { HANDOVER_LIMIT_MS, PREVIOUS_WORKER_SILENT_MS, previousWorkerActive, waitForPreviousWorker } from "./worker-handover.js";
import { WORKER_INSTANCE, type WorkerHeartbeat } from "./worker-heartbeat.js";

const JOB = "cleanup-mega-group-tags";
const CALL = "cleanup_mega_group_tags_batch";
const TOTAL = 50;

/** A 50-batch job whose handler counts how often each page was worked on. */
function fiftyBatches(t: TestContext, onBatch: (page: number) => void = () => undefined) {
  resetStopForTests();
  t.after(resetStopForTests);
  const w = world(t, {
    [JOB]: { status: "running", run_id: "r1", cursor: 0, progress: {}, started_at: iso(-60_000), updated_at: iso(-1_000), state_revision: 3 },
  });
  const pages: number[] = [];
  w.rpc[CALL] = ({ p_cursor, p_after_id }) => {
    const page = Number(p_cursor ?? p_after_id ?? 0);
    pages.push(page);
    onBatch(page);
    return [{ done: page + 1 >= TOTAL, next_cursor: String(page + 1), groups_processed: 1, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 }];
  };
  return { w, pages };
}

test("a stop during batch 1 saves that batch and starts no other", async (t) => {
  const { w, pages } = fiftyBatches(t, () => { requestStop(); requestStop(); });
  await tick();
  assert.deepEqual(pages, [0]);
  assert.equal(w.ops[JOB].status, "running");
  assert.equal(String(w.ops[JOB].cursor), "1");
  assert.equal(w.ops[JOB].progress?.groups_processed, 1);
});

test("a stop while a batch is being saved keeps that save and starts no other batch", async (t) => {
  const { w, pages } = fiftyBatches(t);
  w.afterSave = () => { if (w.ops[JOB].progress?.groups_processed === 3) requestStop(); };
  await tick();
  assert.deepEqual(pages, [0, 1, 2]);
  assert.equal(String(w.ops[JOB].cursor), "3");
});

test("the next worker continues at the saved place, without a repeat or a gap", async (t) => {
  const { w, pages } = fiftyBatches(t, (page) => { if (page === 6 && !isStopping()) requestStop(); });
  await tick();
  assert.equal(pages.length, 7);
  resetStopForTests(); // the next worker
  await tick();
  assert.deepEqual(pages, Array.from({ length: TOTAL }, (_, page) => page));
  assert.equal(w.ops[JOB].status, "completed");
  assert.equal(w.ops[JOB].progress?.groups_processed, TOTAL);
});

test("a round that begins after a stop starts no job", async (t) => {
  const { pages } = fiftyBatches(t);
  requestStop();
  await tick();
  assert.deepEqual(pages, []);
});

test("a stop ends the sleep between rounds", async (t) => {
  resetStopForTests();
  t.after(resetStopForTests);
  const startedAt = performance.now();
  const sleeping = sleepUnlessStopping(60_000);
  requestStop();
  await sleeping;
  await sleepUnlessStopping(60_000);
  assert.ok(performance.now() - startedAt < 5_000);
});

test("two workers holding the same job cannot both save a batch", async (t) => {
  const { w, pages } = fiftyBatches(t);
  const loaded = () => structuredClone(w.ops[JOB]) as OpState;
  await Promise.all([runOperation(JOB, loaded()), runOperation(JOB, loaded())]);
  // Both did page 0, which is why a new worker also waits for the old one (below).
  assert.equal(pages.filter((page) => page === 0).length, 2);
  assert.equal(pages.length, TOTAL + 1, "the refused worker dropped the job after one batch");
  assert.equal(w.ops[JOB].progress?.groups_processed, TOTAL, "nothing is counted twice");
  assert.equal(w.ops[JOB].status, "completed");
});

// ── A starting worker waits for the previous one ─────────────────────────────

const NOW = Date.parse("2026-12-24T20:00:00.000Z");
const beat = (extra: Partial<WorkerHeartbeat> = {}): WorkerHeartbeat => ({
  status: "running", sha: null, instance: "previous", updated_at: new Date(NOW - 30_000).toISOString(), ...extra,
});

test("only a different worker that was heard from recently holds up a start", () => {
  assert.equal(previousWorkerActive(beat(), NOW), true);
  assert.equal(previousWorkerActive(beat({ status: "stopped" }), NOW), false);
  assert.equal(previousWorkerActive(beat({ instance: WORKER_INSTANCE }), NOW), false);
  assert.equal(previousWorkerActive(beat({ instance: undefined }), NOW), true, "written by an older version");
  assert.equal(previousWorkerActive(beat({ updated_at: new Date(NOW - PREVIOUS_WORKER_SILENT_MS).toISOString() }), NOW), false);
  assert.equal(previousWorkerActive(null, NOW), false);
});

/** Runs the wait against a clock that moves only when the worker waits. */
async function waited(read: (nowMs: number) => WorkerHeartbeat | null): Promise<number> {
  let clock = NOW;
  await waitForPreviousWorker(async () => read(clock), async (ms) => { clock += ms; }, () => clock);
  return clock - NOW;
}

test("a starting worker waits until the previous one reports that it stopped", async () => {
  resetStopForTests();
  const fresh = (nowMs: number, status: WorkerHeartbeat["status"]) => beat({ status, updated_at: new Date(nowMs).toISOString() });
  assert.equal(await waited((nowMs) => fresh(nowMs, nowMs - NOW < 100_000 ? "running" : "stopped")), 100_000);
  assert.equal(await waited(() => null), 0);
});

test("the wait ends when the previous worker was killed, and never passes its limit", async () => {
  resetStopForTests();
  assert.equal(await waited(() => beat({ instance: undefined })), PREVIOUS_WORKER_SILENT_MS - 30_000);
  assert.equal(await waited(() => beat()), PREVIOUS_WORKER_SILENT_MS - 30_000);
  assert.equal(await waited((nowMs) => beat({ updated_at: new Date(nowMs).toISOString() })), HANDOVER_LIMIT_MS);
  assert.equal(await waited(() => { throw new Error("database unavailable"); }), HANDOVER_LIMIT_MS);
});

test("a stop ends the wait for the previous worker", async (t) => {
  t.after(resetStopForTests);
  assert.equal(await waited((nowMs) => {
    if (nowMs - NOW >= 10_000) requestStop();
    return beat({ updated_at: new Date(nowMs).toISOString() });
  }), 12_000);
});
