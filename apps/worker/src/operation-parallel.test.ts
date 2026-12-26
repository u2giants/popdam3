/**
 * Issue 2104: a small, fixed number of jobs run at the same time inside the one
 * worker. Drives the real scheduling pass; each handler call waits until the
 * test lets it answer, so the tests decide exactly what overlaps.
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createStoredMetaResponse, metaAsyncBusy, synchronizeMetaReservations } from "./meta-model-api.js";
import { activeJobsFinished, startReadyJob } from "./operation-loop.js";
import { iso, world } from "./operation-loop-trace-harness.js";
import { activeJobs, beginTurn, resetTurnsForTests } from "./operation-turns.js";
import { requestStop, resetStopForTests } from "./shutdown.js";
import type { OpState } from "./types.js";

/** Three jobs in three lanes without conflicts, and the database call each one's batch makes. */
const CLEANUP = "cleanup-mega-group-tags";
const EMBED = "embed-dam-search";
const PDF = "rich-pdf-extract";
const RELINK = "relink-orphaned-assets"; // same lane as CLEANUP
const TAG = "ai-tag-all";
const REPROCESS = "reprocess-metadata"; // other lane than TAG, but they conflict

const op = (extra: Partial<OpState> = {}): OpState => ({
  status: "running", run_id: "r1", cursor: 0, progress: {}, started_at: iso(-60_000), updated_at: iso(-1_000), state_revision: 3, ...extra,
});

function setup(t: TestContext, ops: Record<string, OpState>) {
  resetTurnsForTests();
  resetStopForTests();
  const w = world(t, ops);
  const calls: Record<string, Array<() => void>> = { [CLEANUP]: [], [EMBED]: [] };
  const counts = { [CLEANUP]: 0, [EMBED]: 0 };
  /** What the job's next batches return. */
  const answers: Record<string, () => unknown> = {
    [CLEANUP]: () => [{ done: false, next_cursor: null, groups_processed: 1, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 }],
    [EMBED]: () => ({ pending_documents: 5, leased_documents: 0 }),
  };
  const inner = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const job = url.includes("cleanup_mega_group_tags_batch") ? CLEANUP : url.includes("get_dam_search_embedding_status") ? EMBED : null;
    if (job) {
      counts[job]++;
      await new Promise<void>((resolve) => calls[job].push(resolve));
    }
    return inner(input, init);
  });
  w.rpc.cleanup_mega_group_tags_batch = () => answers[CLEANUP]();
  w.rpc.get_dam_search_embedding_status = () => answers[EMBED]();
  const until = async (condition: () => boolean, what: string) => {
    for (let i = 0; i < 2_000 && !condition(); i++) await new Promise((resolve) => setImmediate(resolve));
    assert.ok(condition(), what);
  };
  /** Let one waiting batch of the job finish. */
  const answer = async (job: string) => {
    await until(() => calls[job].length > 0, `${job} is working on a batch`);
    calls[job].shift()!();
  };
  t.after(async () => {
    requestStop();
    let done = false;
    void activeJobsFinished().then(() => { done = true; });
    while (!done) {
      for (const waiting of Object.values(calls)) waiting.splice(0).forEach((resolve) => resolve());
      await new Promise((resolve) => setImmediate(resolve));
    }
    resetStopForTests();
    resetTurnsForTests();
  });
  return { w, counts, answers, answer, until };
}
const active = () => [...activeJobs()].sort();

test("two unrelated jobs progress at the same time, and the limit holds", async (t) => {
  const { w, counts, answer, until } = setup(t, { [CLEANUP]: op(), [EMBED]: op(), [PDF]: op() });
  assert.equal(await startReadyJob(2), true);
  assert.equal(await startReadyJob(2), true);
  assert.equal(active().length, 2);
  const both = active();
  w.take();
  assert.equal(await startReadyJob(2), false, "full");
  assert.deepEqual(w.take().filter((entry) => entry === "load"), [], "a full worker does nothing");
  assert.deepEqual(active(), both);
  assert.deepEqual(both, [CLEANUP, EMBED]);
  await answer(CLEANUP);
  await answer(EMBED);
  await until(() => counts[CLEANUP] === 2 && counts[EMBED] === 2, "each saved a batch and began the next");
  assert.equal(w.ops[CLEANUP].progress?.groups_processed, 1);
  assert.equal(w.ops[EMBED].cursor, 1);
});

test("when the limit drops, a job too many stops after its saved batch and goes on later", async (t) => {
  const { w, counts, answer, until } = setup(t, { [CLEANUP]: op(), [EMBED]: op() });
  await startReadyJob(2);
  await startReadyJob(2);
  await startReadyJob(1);
  assert.deepEqual(active(), [CLEANUP, EMBED], "a batch in progress is not cut short");
  await answer(CLEANUP);
  await until(() => !activeJobs().has(CLEANUP), "the first to save steps aside");
  assert.equal(w.ops[CLEANUP].progress?.groups_processed, 1);
  assert.equal(w.ops[CLEANUP].status, "running");
  await answer(EMBED);
  await until(() => counts[EMBED] === 2, "the other keeps its turn");
  assert.deepEqual(active(), [EMBED]);
  await startReadyJob(2);
  await until(() => counts[CLEANUP] === 2, "it goes on when there is room");
});

test("with a limit of one, jobs run one after another", async (t) => {
  const { counts, until } = setup(t, { [CLEANUP]: op({ updated_at: iso(-2_000) }), [EMBED]: op() });
  await startReadyJob(1);
  await until(() => counts[CLEANUP] === 1, "first job started");
  assert.equal(await startReadyJob(1), false);
  assert.deepEqual(active(), [CLEANUP]);
  assert.equal(counts[EMBED], 0);
});

const SINGLE = "ai-tag-single-11111111-1111-4111-8111-111111111111";
const DELETES_NEW_TAGS = [TAG, "ai-tag-untagged", "ai-tag-new", "ai-tag-groups", "ai-tag-parallel", SINGLE]
  .flatMap((tagging) => [["that would lose new tags", CLEANUP, tagging], ["that would lose new tags", tagging, CLEANUP]] as const);

for (const [why, first, second] of [
  ["in the same lane", CLEANUP, RELINK],
  ["that conflicts", TAG, REPROCESS],
  ...DELETES_NEW_TAGS,
  ["that would save a PDF result without its group", PDF, RELINK],
  ["that would save a PDF result without its group", RELINK, PDF],
  ...["erp-enrichment", REPROCESS, "backfill-sku-names"].flatMap((job) => [
    ["that writes the same group fields", "rebuild-style-groups", job], ["that writes the same group fields", job, "rebuild-style-groups"],
  ] as const),
] as const) {
  for (const status of ["running", "queued", "interrupted"] as const) {
    test(`${second} (${status}), a job ${why}, is not started beside ${first}, nor called stuck`, async (t) => {
      const { w } = setup(t, {
        [first]: op(),
        [second]: op({ status, updated_at: iso(-20 * 60_000), ...(status === "interrupted" ? { interruption_reason_code: "gateway_timeout" } : {}) }),
      });
      beginTurn(first);
      const before = structuredClone(w.ops[second]);
      await startReadyJob(3);
      await startReadyJob(3);
      assert.deepEqual(active(), [first]);
      assert.deepEqual(w.ops[second], before);
    });
  }
}

test("one job failing or throwing leaves the other running", async (t) => {
  const { w, counts, answers, answer, until } = setup(t, { [CLEANUP]: op(), [EMBED]: op() });
  await startReadyJob(2);
  await startReadyJob(2);
  answers[EMBED] = () => ({ status: 400, body: { message: "boom" } });
  // The failure cannot even be saved: the whole turn throws.
  w.refuse = (key) => { if (key === EMBED) throw new Error("database gone"); return undefined; };
  await answer(EMBED);
  await until(() => !activeJobs().has(EMBED), "the failed turn ended");
  assert.deepEqual(active(), [CLEANUP]);
  await answer(CLEANUP);
  await until(() => counts[CLEANUP] === 2, "the other job went on");
  assert.equal(w.ops[CLEANUP].status, "running");
});

test("Stop on one of two jobs ends only that one, and its lane stays taken until its batch is over", async (t) => {
  const { w, counts, answer, until } = setup(t, { [CLEANUP]: op(), [EMBED]: op() });
  await startReadyJob(3);
  await startReadyJob(3);
  await until(() => counts[CLEANUP] === 1 && counts[EMBED] === 1, "both working");
  const stopped = op({ status: "interrupted", interruption_reason_code: "user_stop", state_revision: 4 });
  w.ops[CLEANUP] = structuredClone(stopped);
  w.ops[RELINK] = op({ status: "queued" });
  await startReadyJob(3);
  assert.equal(w.ops[RELINK].status, "queued", "the stopped job is still finishing its batch");
  await answer(CLEANUP);
  await until(() => !activeJobs().has(CLEANUP), "the stopped job ended");
  assert.deepEqual(w.ops[CLEANUP], stopped, "nothing was saved after Stop");
  await answer(EMBED);
  await until(() => counts[EMBED] === 2, "the other job went on");
});

test("a shutdown with two active jobs saves both batches and starts no other", async (t) => {
  const { w, counts, answer } = setup(t, { [CLEANUP]: op(), [EMBED]: op() });
  await startReadyJob(2);
  await startReadyJob(2);
  requestStop();
  const finished = activeJobsFinished();
  await answer(CLEANUP);
  await answer(EMBED);
  await finished;
  assert.deepEqual(active(), []);
  assert.deepEqual(counts, { [CLEANUP]: 1, [EMBED]: 1 });
  assert.equal(w.ops[CLEANUP].progress?.groups_processed, 1);
  assert.equal(w.ops[EMBED].cursor, 1);
  assert.equal(w.ops[CLEANUP].status, "running", "the next worker continues it");
  await startReadyJob(2);
  assert.deepEqual(active(), []);
});

test("a job that ends while a pass is reading is not run again from what that pass read", async (t) => {
  const { w, counts, answers, answer, until } = setup(t, { [CLEANUP]: op() });
  await startReadyJob(2);
  await until(() => counts[CLEANUP] === 1, "working");
  answers[CLEANUP] = () => [{ done: true, next_cursor: null, groups_processed: 1, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 }];
  // The pass has read the job as running; it then finishes before the pass chooses.
  const inner = globalThis.fetch;
  let held = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const reply = await inner(input, init);
    if (!held && String(input).includes("BULK_OPERATIONS") && (init?.method ?? "GET") === "GET") {
      held = true;
      await answer(CLEANUP);
      await until(() => activeJobs().size === 0, "ended during the read");
    }
    return reply;
  });
  await startReadyJob(2);
  assert.ok(held);
  assert.equal(w.ops[CLEANUP].status, "completed");
  assert.equal(counts[CLEANUP], 1, "its page was not repeated");
  assert.deepEqual(active(), []);
});

test("a pass that read the jobs before a paid Meta submission does not free its place", async (t) => {
  const { until } = setup(t, {});
  let respond!: (response: Response) => void;
  let sent = 0;
  const send = async () => { sent++; return new Promise<Response>((resolve) => { respond = resolve; }); };
  t.mock.method(globalThis, "fetch", send);
  const submission = createStoredMetaResponse("key", { model: "meta-direct/fixture", messages: [{ role: "user", content: "x" }] }, 1_000, "owner-a");
  submission.catch(() => undefined);
  await until(() => sent === 1, "sent");
  synchronizeMetaReservations({ a: op({ run_id: "owner-a" }) }); // read before the submission was claimed
  assert.equal(metaAsyncBusy("owner-b"), true, "another job may not submit at the same time");
  respond(new Response("no", { status: 400 }));
  await assert.rejects(submission);
  synchronizeMetaReservations({});
  assert.equal(metaAsyncBusy("owner-b"), false);
});
