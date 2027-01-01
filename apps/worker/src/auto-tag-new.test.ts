import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { maybeQueueAutoTagging, popsgRunId, queueThroughGuardedWrite, resetAutoTagForTests, AUTO_TAG_CHECK_MS, FAILED_RETRY_MS, type AutoTagDeps } from "./auto-tag-new.js";
import { requestTaggingRestart } from "./meta-refusal.js";
import type { OpState } from "./types.js";

const WAITING = [{ id: "a", primary_sort_tier: 1 }];
function deps(over: Partial<AutoTagDeps> = {}, ops: Record<string, OpState> = {}) {
  const calls: Array<{ key: string; state: OpState; rev: number }> = [];
  let t = 1_000_000_000_000;
  const d: AutoTagDeps = {
    enabled: async () => true, popdamWaiting: async () => WAITING, nextStepReady: async () => true, popsgPending: async () => true,
    popsgRunId: async () => "popsg-run", loadOps: async () => ops,
    queue: async (key, state, rev) => { calls.push({ key, state, rev }); return true; },
    alertIfStalled: async () => undefined, now: () => t, ...over,
  };
  return { d, ops, calls, advance: (ms: number) => { t += ms; } };
}
beforeEach(() => resetAutoTagForTests());

test("the automatic scheduler only discovers with a discover configuration", async (t) => {
  const runId = "synthetic-run";
  let value: Record<string, unknown>;
  const fetch = t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.match(url.pathname, /\/admin_config$/);
    assert.equal(url.searchParams.get("key"), "eq.AI_TAG_POPSG_RUN");
    return Response.json([{ value }]);
  });
  const { d, calls, advance } = deps({
    popsgRunId, popdamWaiting: async () => [],
    popsgPending: async () => assert.fail("unexpected discovery check"),
  });
  for (const config of [
    { discover: true, sample_file_ids: ["abcdef00-0000-4000-8000-000000000001"] },
    { discover: true, mode: "sample" },
    { discover: false },
  ]) {
    value = { run_id: runId, ...config };
    assert.deepEqual(await maybeQueueAutoTagging(d), []);
    advance(AUTO_TAG_CHECK_MS);
  }
  assert.equal(calls.length, 0);
  value = { run_id: runId, discover: true, mode: "discover" };
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-popsg"]);
  assert.equal(calls[0].state.run_id, runId);
  assert.equal(calls[0].state.params?.automatic, true);
  assert.equal(fetch.mock.callCount(), 4);
});

test("queues both systems when new files wait and runs are idle", async () => {
  const { d, calls } = deps({}, { "ai-tag-popsg": { status: "completed", state_revision: 7, updated_at: new Date(0).toISOString() } });
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-new", "ai-tag-popsg"]);
  assert.equal(calls[1].state.run_id, "popsg-run");
  assert.equal(calls[1].rev, 7);
  assert.equal(calls[0].state.status, "queued");
  assert.equal(calls[0].state.cursor, 0, "a run without a cursor is failed by the loop");
  assert.equal(JSON.parse(JSON.stringify(calls[1].state)).cursor, 0);
});

test("leaves running or queued runs alone", async () => {
  const { d, calls } = deps({}, { "ai-tag-new": { status: "running" }, "ai-tag-popsg": { status: "queued" } });
  assert.deepEqual(await maybeQueueAutoTagging(d), []);
  assert.equal(calls.length, 0);
});

test("does nothing when nothing is waiting, when switched off, or between checks", async () => {
  const idle = deps({ popdamWaiting: async () => [], popsgPending: async () => false }, {
    "ai-tag-popsg": { status: "completed", progress: { full_pass: { finished_at: new Date(1_000_000_000_000 - DAY_MS).toISOString(), rule_version: "vision-v2" } } },
  });
  assert.deepEqual(await maybeQueueAutoTagging(idle.d), []);
  resetAutoTagForTests();
  assert.deepEqual(await maybeQueueAutoTagging(deps({ enabled: async () => false }).d), []);
  resetAutoTagForTests();
  const s = deps();
  await maybeQueueAutoTagging(s.d);
  assert.deepEqual(await maybeQueueAutoTagging(s.d), []);
  s.advance(AUTO_TAG_CHECK_MS);
  assert.equal((await maybeQueueAutoTagging(s.d)).length, 2);
});

test("waits 30 minutes before restarting a run that failed", async () => {
  const recent = new Date(1_000_000_000_000 - 60_000).toISOString();
  const old = new Date(1_000_000_000_000 - FAILED_RETRY_MS - 1).toISOString();
  const { d } = deps({}, { "ai-tag-new": { status: "failed", updated_at: recent }, "ai-tag-popsg": { status: "failed", updated_at: old } });
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-popsg"]);
});

test("runs Meta refused carry on from the same place at once; other failures still wait", async () => {
  const updated_at = new Date(1_000_000_000_000 - 60_000).toISOString();
  const refused: OpState = { status: "failed", error: "Meta refused the batch submission (HTTP 402, billing); fix billing", updated_at, state_revision: 4 };
  const run = async (ops: Record<string, OpState>, over: Partial<AutoTagDeps> = {}) => {
    resetAutoTagForTests();
    const s = deps({ ...over }, { "ai-tag-popsg": { status: "running" }, ...ops });
    return { queued: await maybeQueueAutoTagging(s.d), calls: s.calls };
  };
  const groups = { ...refused, cursor: "place", params: { group_ids: ["g"] }, progress: { tagged: 3 } } as OpState;
  const both = await run({ "ai-tag-new": refused, "ai-tag-groups": groups });
  assert.deepEqual(both.queued, ["ai-tag-new", "ai-tag-groups"]);
  const manual = await run({ "ai-tag-new": refused, "ai-tag-groups": groups }, { enabled: async () => false });
  assert.deepEqual(manual.queued, ["ai-tag-groups"]);
  assert.equal(manual.calls[0].state.cursor, "place");
  assert.equal(both.calls[1].rev, 4);
  assert.deepEqual([both.calls[1].state.cursor, both.calls[1].state.params, both.calls[1].state.progress], ["place", { group_ids: ["g"] }, { tagged: 3 }]);
  assert.equal(both.calls[1].state.external_job, undefined);
  assert.deepEqual((await run({ "ai-tag-groups": groups }, { nextStepReady: async () => false, popdamWaiting: async () => [] })).queued, [], "no step left");
  assert.deepEqual((await run({ "ai-tag-new": { ...refused, error: "Meta rejected the batch submission (HTTP 400)" } })).queued, []);
  assert.deepEqual((await run({ "ai-tag-new": { ...refused, status: "interrupted", interruption_reason_code: "user_stop" } })).queued, [], "Stop holds");
});

test("a refused run is picked up without waiting for the next five-minute check", async () => {
  const s = deps({ popdamWaiting: async () => [] }, { "ai-tag-popsg": { status: "running" } });
  await maybeQueueAutoTagging(s.d);
  s.ops["ai-tag-new"] = { status: "failed", error: "Meta refused the batch submission (HTTP 402, billing)", updated_at: new Date(1_000_000_000_000).toISOString() };
  assert.deepEqual(await maybeQueueAutoTagging(s.d), []);
  requestTaggingRestart();
  assert.deepEqual(await maybeQueueAutoTagging(s.d), ["ai-tag-new"]);
});

test("never undoes an owner Stop, waits on auto-resume, and cools down after a finished run", async () => {
  const t = 1_000_000_000_000;
  const { d } = deps({}, {
    "ai-tag-new": { status: "interrupted", interruption_reason_code: "user_stop", updated_at: new Date(0).toISOString() },
    "ai-tag-popsg": { status: "interrupted", interruption_reason_code: "rate_limited", cursor: "11111111-1111-4111-8111-111111111111", next_auto_resume_at: new Date(t + 60_000).toISOString() },
  });
  assert.deepEqual(await maybeQueueAutoTagging(d), []);
  resetAutoTagForTests();
  const done = deps({}, { "ai-tag-new": { status: "completed", updated_at: new Date(t - 60_000).toISOString() } });
  assert.deepEqual(await maybeQueueAutoTagging(done.d), ["ai-tag-popsg"]);
});

test("does not wait on an auto-resume the loop can never perform", async () => {
  const t = 1_000_000_000_000;
  const { d } = deps({}, {
    "ai-tag-popsg": { status: "interrupted", interruption_reason_code: "rate_limited", cursor: "not-a-uuid", updated_at: new Date(0).toISOString(), next_auto_resume_at: new Date(t + 60_000).toISOString() },
  });
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-new", "ai-tag-popsg"]);
});

test("a re-queue refused by the guarded writer is logged, not dropped (#1951)", async () => {
  const logs: Array<{ message: string; meta: Record<string, unknown> }> = [];
  const warn = (message: string, meta: Record<string, unknown>) => { logs.push({ message, meta }); };
  const refused = async () => ({ data: { ok: false, reason: "external_job_protected" }, error: null });
  assert.equal(await queueThroughGuardedWrite("ai-tag-new", { status: "queued" } as OpState, 9, refused, warn), false);
  assert.equal(logs.length, 1);
  assert.match(logs[0].message, /refused/);
  assert.equal(logs[0].meta.reason, "external_job_protected");
  const accepted = async () => ({ data: { ok: true }, error: null });
  assert.equal(await queueThroughGuardedWrite("ai-tag-new", { status: "queued" } as OpState, 9, accepted, warn), true);
  assert.equal(logs.length, 1);
});

test("a failed stall check never stops tagging", async () => {
  const { d } = deps({ alertIfStalled: async () => { throw new Error("mail down"); } });
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-new", "ai-tag-popsg"]);
});

// PopSG automatic runs ask only for files added in the last 14 days, and keep the last finished full pass (#2199).
const DAY_MS = 24 * 60 * 60 * 1000;
const popsgQueuedState = async (ops: Record<string, OpState>) => {
  const { d, calls } = deps({}, ops);
  await maybeQueueAutoTagging(d);
  const state = calls.find(c => c.key === "ai-tag-popsg")?.state;
  assert.ok(state, "the PopSG run was queued");
  return state;
};

test("automatic PopSG run asks for the last 14 days and keeps the finished full pass (#2199)", async () => {
  const now = 1_000_000_000_000;
  const full_pass = { finished_at: new Date(now - DAY_MS).toISOString(), rule_version: "vision-v2" };
  const state = await popsgQueuedState({ "ai-tag-popsg": { status: "completed", updated_at: new Date(0).toISOString(), progress: { full_pass } } });
  assert.equal(state.params?.created_since, new Date(now - 14 * DAY_MS).toISOString());
  assert.equal(state.params?.automatic, true);
  assert.deepEqual(state.progress?.full_pass, full_pass);
});

test("automatic PopSG run has no window when the last full pass finished 8 days ago (#2199)", async () => {
  const now = 1_000_000_000_000;
  const full_pass = { finished_at: new Date(now - 8 * DAY_MS).toISOString(), rule_version: "vision-v2" };
  const state = await popsgQueuedState({ "ai-tag-popsg": { status: "completed", updated_at: new Date(0).toISOString(), progress: { full_pass } } });
  assert.equal(state.params?.created_since, undefined);
});

test("automatic PopSG run has no window when no full pass has ever finished (#2199)", async () => {
  const state = await popsgQueuedState({ "ai-tag-popsg": { status: "completed", updated_at: new Date(0).toISOString() } });
  assert.equal(state.params?.created_since, undefined);
});

test("automatic PopSG run has no window when the last full pass used an older rule version (#2199)", async () => {
  const now = 1_000_000_000_000;
  const full_pass = { finished_at: new Date(now - DAY_MS).toISOString(), rule_version: "vision-v1" };
  const state = await popsgQueuedState({ "ai-tag-popsg": { status: "completed", updated_at: new Date(0).toISOString(), progress: { full_pass } } });
  assert.equal(state.params?.created_since, undefined);
});

test("a quiet library gets a full PopSG pass at seven days (#2386)", async () => {
  const full_pass = { finished_at: new Date(1_000_000_000_000 - 7 * DAY_MS + AUTO_TAG_CHECK_MS).toISOString(), rule_version: "vision-v2" };
  const { d, calls, advance } = deps({ popdamWaiting: async () => [], popsgPending: async () => false }, {
    "ai-tag-popsg": { status: "completed", progress: { full_pass } },
  });
  assert.deepEqual(await maybeQueueAutoTagging(d), []);
  advance(AUTO_TAG_CHECK_MS);
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-popsg"]);
  assert.deepEqual(calls[0].state.params, { automatic: true, rule_version: "vision-v2" });
});

test("one check reads the waiting PopDAM files once, for the alert and the queue (#2529)", async () => {
  let reads = 0, alertSaw = 0;
  const { d } = deps({
    popdamWaiting: async () => { reads++; return WAITING; },
    alertIfStalled: async (_ops, waiting) => { alertSaw = (await waiting()).length; },
  }, { "ai-tag-popsg": { status: "running" } });
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-new"]);
  assert.deepEqual([reads, alertSaw], [1, 1]);
});

test("a failed read of the waiting files is reported, not repeated, and does not hold back PopSG (#2529)", async () => {
  let reads = 0;
  const { d, calls } = deps({
    popdamWaiting: async () => { reads++; throw new Error("statement timeout"); },
    alertIfStalled: (_ops, waiting) => waiting(),
  });
  await assert.rejects(maybeQueueAutoTagging(d), /statement timeout/);
  assert.equal(reads, 1);
  assert.deepEqual(calls.map(c => c.key), ["ai-tag-popsg"]);
});

test("a check that finishes after its time limit cannot queue a second run (#2529)", async () => {
  // The database's rule: a write must name the revision that is stored now.
  let stored: OpState = { status: "completed", state_revision: 3, updated_at: new Date(0).toISOString() };
  const writes: string[] = [];
  const queue: AutoTagDeps["queue"] = (opKey, state, rev) => queueThroughGuardedWrite(opKey, state, rev, async (_fn, params) => {
    if (params.p_expected_revision !== stored.state_revision) return { data: { ok: false, reason: "revision_conflict" }, error: null };
    stored = { ...(params.p_op_state as OpState), state_revision: stored.state_revision! + 1 };
    writes.push(stored.run_id!);
    return { data: { ok: true }, error: null };
  }, () => undefined);
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const loadOps = async () => ({ "ai-tag-new": stored, "ai-tag-popsg": { status: "running" } as OpState });
  const late = deps({ loadOps, queue, popdamWaiting: async () => { await slow; return WAITING; } });
  const lateCheck = maybeQueueAutoTagging(late.d);
  const next = deps({ loadOps, queue });
  next.advance(AUTO_TAG_CHECK_MS);
  assert.deepEqual(await maybeQueueAutoTagging(next.d), ["ai-tag-new"]);
  release();
  assert.deepEqual(await lateCheck, []);
  assert.equal(writes.length, 1);
});
