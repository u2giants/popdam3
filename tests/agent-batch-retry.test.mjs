import assert from "node:assert/strict";
import test from "node:test";
import { claimFor, enqueue, finishBatch, heldBatch } from "../supabase/functions/_shared/agent-requests.ts";
import { FailingDb } from "../supabase/functions/_shared/failing-db-harness.ts";

for (const kind of ["AI_SENTINEL_SCAN", "BLANK_THUMB_CLEANUP"]) {
  test(`${kind} ignores a retry after the same bridge claims the next batch`, async () => {
    const agent = { id: "agent-1", agent_type: "bridge" };
    const db = new FailingDb({ agent_registrations: [agent] }).client;
    const report = (...ids) => heldBatch(db, agent.id, kind, ids.map(asset_id => ({ asset_id })));
    await enqueue(db, kind, { batch: [{ id: "a" }, { id: "b" }] });
    const [first] = await claimFor(db, agent, [kind]);
    await finishBatch(db, kind, first, agent.id, { processed: 2 }, [{ id: "c" }, { id: "d" }]);
    const [next] = await claimFor(db, agent, [kind]);

    assert.equal(await report("a", "b"), null);
    assert.equal(await report("c", "c"), null);
    assert.equal(await report("c"), null);
    assert.equal((await report("d", "c")).id, next.id);
  });
}
