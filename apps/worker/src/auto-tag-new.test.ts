import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { maybeQueueAutoTagging, resetAutoTagForTests, AUTO_TAG_CHECK_MS, type AutoTagDeps } from "./auto-tag-new.js";
import type { OpState } from "./types.js";

function deps(over: Partial<AutoTagDeps> = {}, ops: Record<string, OpState> = {}) {
  const calls: Array<{ key: string; state: OpState; rev: number }> = [];
  let t = 1_000_000_000_000;
  const d: AutoTagDeps = {
    enabled: async () => true, popdamPending: async () => true, popsgPending: async () => true,
    popsgRunId: async () => "popsg-run", loadOps: async () => ops,
    queue: async (key, state, rev) => { calls.push({ key, state, rev }); return true; },
    now: () => t, ...over,
  };
  return { d, calls, advance: (ms: number) => { t += ms; } };
}
beforeEach(() => resetAutoTagForTests());

test("queues both systems when new files wait and runs are idle", async () => {
  const { d, calls } = deps({}, { "ai-tag-popsg": { status: "completed", state_revision: 7 } });
  assert.deepEqual(await maybeQueueAutoTagging(d), ["ai-tag-new", "ai-tag-popsg"]);
  assert.equal(calls[1].state.run_id, "popsg-run");
  assert.equal(calls[1].rev, 7);
  assert.equal(calls[0].state.status, "queued");
  assert.equal(calls[0].state.cursor, 0, "a run without a cursor is failed as legacy by the loop");
});

test("leaves running or queued runs alone", async () => {
  const { d, calls } = deps({}, { "ai-tag-new": { status: "running" }, "ai-tag-popsg": { status: "queued" } });
  assert.deepEqual(await maybeQueueAutoTagging(d), []);
  assert.equal(calls.length, 0);
});

test("does nothing when nothing is waiting, when switched off, or between checks", async () => {
  const idle = deps({ popdamPending: async () => false, popsgPending: async () => false });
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
