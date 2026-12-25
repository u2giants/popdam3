/**
 * Issue 2104: jobs share the worker fairly, and a job that only waits its turn
 * is never reported as stuck. Drives the real tick() with a simulated clock.
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { tick } from "./operation-loop.js";
import { iso, NOW, world, type World } from "./operation-loop-trace-harness.js";
import { resetTurnsForTests } from "./operation-turns.js";
import type { OpState } from "./types.js";

const LONG = "cleanup-mega-group-tags";
const LONG_CALL = "cleanup_mega_group_tags_batch";
/** A different lane from LONG and no conflict with it. */
const SHORT = "embed-dam-search";
const SHORT_CALL = "get_dam_search_embedding_status";
const SECOND = 1_000;
const MINUTE = 60 * SECOND;

const op = (extra: Partial<OpState> = {}): OpState => ({
  status: "running", run_id: "r1", cursor: 0, progress: {}, started_at: iso(-MINUTE), updated_at: iso(-SECOND), state_revision: 3, ...extra,
});

/** Two jobs: LONG never ends, SHORT needs `shortBatches` one-second batches. */
function twoJobs(t: TestContext, batchMs: number, { shortBatches = 60, ops = {} as Record<string, OpState> } = {}) {
  resetTurnsForTests();
  t.after(() => resetTurnsForTests());
  const w = world(t, { [LONG]: op({ updated_at: iso(-2 * SECOND) }), [SHORT]: op(), ...ops });
  const batches = { [LONG]: 0, [SHORT]: 0 };
  w.rpc[LONG_CALL] = () => {
    batches[LONG]++;
    w.advance(batchMs);
    return [{ done: false, next_cursor: null, groups_processed: 1, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 }];
  };
  w.rpc[SHORT_CALL] = () => {
    batches[SHORT]++;
    w.advance(SECOND);
    return { pending_documents: Math.max(0, shortBatches - batches[SHORT]), leased_documents: 0 };
  };
  return { w, batches };
}

/** Run rounds one second apart; returns every job saved as interrupted, with the reason. */
async function rounds(w: World, count: number, until = () => false): Promise<string[]> {
  const stopped: string[] = [];
  for (let i = 0; i < count && !until(); i++) {
    await tick();
    for (const entry of w.take() as Array<{ save?: string; set?: Partial<OpState> }>) {
      if (entry.set?.status === "interrupted") stopped.push(`${entry.save}: ${entry.set.interruption_reason_code}`);
    }
    w.advance(SECOND);
  }
  return stopped;
}

for (const [name, batchMs] of [["5 seconds", 5 * SECOND], ["20 seconds", 20 * SECOND], ["12 minutes", 12 * MINUTE]] as const) {
  test(`a waiting job finishes and is never called stuck when the long job takes ${name} per batch`, async (t) => {
    const { w, batches } = twoJobs(t, batchMs);
    const stopped = await rounds(w, 30, () => w.ops[SHORT].status === "completed");
    const seen = `rounds that stopped it: ${stopped.length}; waiting job ran ${batches[SHORT]} batches and is ${w.ops[SHORT].status}`;
    assert.equal(w.ops[SHORT].status, "completed", seen);
    assert.deepEqual(stopped, []);
    assert.equal(w.ops[SHORT].auto_resume_attempts, undefined);
    assert.equal(w.ops[LONG].status, "running");
    assert.ok(batches[LONG] >= 1);
  });
}

test("two long jobs take turns of about five minutes each", async (t) => {
  const { w, batches } = twoJobs(t, 20 * SECOND, { shortBatches: 1e9 });
  await rounds(w, 4);
  assert.equal(batches[LONG], 2 * 15, "15 batches of 20 seconds, twice");
  assert.equal(batches[SHORT], 2 * 50, "fifty one-second batches are under five minutes");
});

test("a job alone keeps its fifty batches", async (t) => {
  const { w, batches } = twoJobs(t, 20 * SECOND);
  delete w.ops[SHORT];
  await rounds(w, 1);
  assert.equal(batches[LONG], 50);
});

test("a job started during another job's turn runs when that turn ends", async (t) => {
  const { w, batches } = twoJobs(t, 20 * SECOND);
  delete w.ops[SHORT];
  w.afterSave = () => {
    if (batches[LONG] === 3) w.ops[SHORT] ??= op({ status: "queued", updated_at: new Date().toISOString() });
  };
  await rounds(w, 2);
  assert.equal(batches[LONG], 15);
  assert.ok(batches[SHORT] > 0);
});

test("a queued job that may not run beside the current one does not shorten its turn", async (t) => {
  const { w, batches } = twoJobs(t, 20 * SECOND, { ops: { "relink-orphaned-assets": op({ status: "queued" }) } });
  delete w.ops[SHORT];
  await rounds(w, 1);
  assert.equal(batches[LONG], 50);
});

test("a running job nobody works on, with no other job busy, is found after ten minutes", async (t) => {
  const { w } = twoJobs(t, SECOND);
  delete w.ops[SHORT];
  await rounds(w, 1); // another job had a turn; then the worker is free
  delete w.ops[LONG];
  w.ops[SHORT] = op({ updated_at: new Date().toISOString() });
  w.advance(10 * MINUTE + 1);
  assert.deepEqual(await rounds(w, 1), [`${SHORT}: stale_run`]);
});

test("a job that has turns but never saves is found while another job keeps the worker busy", async (t) => {
  const { w, batches } = twoJobs(t, 20 * SECOND, { shortBatches: 1e9 });
  w.refuse = (key, state) => key === SHORT && state.status === "running" ? "status_mismatch" : undefined;
  const stopped = await rounds(w, 12, () => w.ops[SHORT].status !== "running");
  assert.deepEqual(stopped, [`${SHORT}: stale_run`]);
  assert.ok(batches[SHORT] >= 2);
  assert.ok(Date.now() - NOW < 25 * MINUTE);
});

test("a new worker gives jobs left waiting by the previous one a turn before judging them", async (t) => {
  const { w, batches } = twoJobs(t, SECOND, { ops: { [SHORT]: op({ updated_at: iso(-30 * MINUTE) }) } });
  resetTurnsForTests(NOW);
  assert.deepEqual(await rounds(w, 1), []);
  assert.ok(batches[SHORT] > 0);
});
