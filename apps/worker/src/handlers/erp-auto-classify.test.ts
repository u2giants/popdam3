import test from "node:test";
import assert from "node:assert/strict";
import { createErpClassifyCheck, shouldAutoStartErpClassify } from "./erp-classify-check.js";

test("auto-classify starts only for new items when nothing is in progress", () => {
  assert.equal(shouldAutoStartErpClassify(undefined, 3), true);
  assert.equal(shouldAutoStartErpClassify({ status: "completed" }, 3), true);
  assert.equal(shouldAutoStartErpClassify({ status: "completed" }, 0), false);
  assert.equal(shouldAutoStartErpClassify({ status: "running" }, 5), false);
  assert.equal(shouldAutoStartErpClassify({ status: "queued" }, 5), false);
  assert.equal(shouldAutoStartErpClassify({ status: "interrupted" }, 5), false);
});

type Dependencies = Parameters<typeof createErpClassifyCheck>[0];

function fixture(overrides: Partial<Dependencies> = {}) {
  const writes: Parameters<Dependencies["persist"]>[] = [];
  const errors: unknown[] = [];
  const messages: string[] = [];
  const watermarks: string[] = [];
  let now = Date.UTC(2026, 0, 1);
  const check = createErpClassifyCheck({
    now: () => now,
    loadCurrent: async () => undefined,
    countSince: async since => { watermarks.push(since); return 3; },
    persist: async (...args) => { writes.push(args); return true; },
    logger: {
      info: msg => { messages.push(msg); },
      error: (_msg, meta) => { errors.push(meta?.error); },
    },
    ...overrides,
  });
  return { check, writes, errors, messages, watermarks, advance: (ms: number) => { now += ms; } };
}

test("shares an in-flight check and checks again at 30 minutes", async () => {
  const f = fixture();
  const first = f.check();
  assert.equal(f.check(), first);
  await first;
  assert.deepEqual(f.watermarks, ["1970-01-01T00:00:00Z"]);
  const [key, state, guard] = f.writes[0];
  assert.equal(key, "erp-classify");
  assert.deepEqual(guard, { expectedRevision: 0 });
  assert.match(state.run_id ?? "", /^[0-9a-f-]{36}$/);
  const started = "2026-01-01T00:00:00.000Z";
  assert.deepEqual(state, {
    status: "queued", cursor: 0, params: { auto: true }, progress: {}, run_id: state.run_id,
    started_at: started, updated_at: started, queue_position: Date.parse(started),
  });
  assert.equal(f.messages.length, 1);
  f.advance(30 * 60_000 - 1);
  await f.check();
  assert.equal(f.writes.length, 1);
  f.advance(1);
  await f.check();
  assert.equal(f.writes.length, 2);
});

test("uses the last start time and revision, and reports no success after a conflict", async () => {
  const started = "2026-01-01T00:00:00Z";
  const guards: unknown[] = [];
  const f = fixture({
    loadCurrent: async () => ({ status: "completed", started_at: started, state_revision: 7 }),
    persist: async (_key, _state, guard) => { guards.push(guard); return false; },
  });
  await f.check();
  assert.deepEqual(f.watermarks, [started]);
  assert.deepEqual(guards, [{ expectedRevision: 7 }]);
  assert.equal(f.messages.length, 0);
});

for (const query of ["loadCurrent", "countSince"] as const) {
  test(`handles a failed ${query} query without queuing`, async () => {
    const f = fixture({ [query]: async () => { throw new Error(query); } });
    await f.check();
    assert.deepEqual(f.errors, [query]);
    assert.equal(f.writes.length, 0);
    assert.equal(f.messages.length, 0);
  });
}
