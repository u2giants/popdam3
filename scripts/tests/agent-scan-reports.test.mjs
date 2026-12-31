import assert from "node:assert/strict";
import test from "node:test";
import { FailingDb } from "../../supabase/functions/_shared/failing-db-harness.ts";
import {
  asScan, cancel, claimFor, current, enqueue, finishBatch, heldBatch, progress, recoverBatches, renewScanReport,
} from "../../supabase/functions/_shared/agent-requests.ts";

async function start(kind) {
  const agent_type = kind === "TIFF_SCAN" ? "windows-render" : "bridge";
  const db = new FailingDb({ agent_registrations: [{ id: "a", agent_type }, { id: "b", agent_type }] });
  await enqueue(db.client, kind, { batch: [{ id: "first" }], total_ai: 2 });
  const [scan] = await claimFor(db.client, { id: "a" }, [kind]);
  return { db, scan };
}

test("a cleared TIFF scan cannot renew, even with the original session id", async () => {
  const { db, scan } = await start("TIFF_SCAN");
  const report = (session) => renewScanReport(db.client, "a", scan.kind, session);
  assert.equal(await report(null), null);
  assert.equal(await report("another"), null);
  db.rows("agent_requests")[0].lease_ends_at = new Date(0).toISOString();
  assert.equal((await report(scan.id)).id, scan.id);
  await cancel(db.client, scan.id, "cleared");
  assert.equal(await report(scan.id), null);
});

test("crawl reports require the right run, a live lease and a successful renewal", async () => {
  const { db, scan } = await start("STYLE_GUIDE_CRAWL");
  await progress(db.client, scan, { id: "a" }, { run_id: "run" });
  const report = (run) => renewScanReport(db.client, "a", scan.kind, run);
  assert.equal(await report("other"), null);
  assert.equal((await report("run")).id, scan.id);
  db.rows("agent_requests")[0].lease_ends_at = new Date(0).toISOString();
  assert.equal(await report("run"), null);
  const [replacement] = await claimFor(db.client, { id: "b" }, [scan.kind]);
  await progress(db.client, replacement, { id: "b" }, { run_id: "run" });
  assert.equal(await report("run"), null);
  db.rpcs.renew_agent_request = () => false;
  assert.equal(await renewScanReport(db.client, "b", scan.kind, "run"), null);
});

for (const kind of ["AI_SENTINEL_SCAN", "BLANK_THUMB_CLEANUP"]) test(`a failed ${kind} enqueue stays pending and the next check-in recovers exactly one successor`, async () => {
  const { db, scan } = await start(kind);
  db.rows("agent_requests")[0].created_at = new Date(0).toISOString();
  const counts = { found: 1, processed: 1 };
  const batch = [{ id: "second" }];
  db.fail("rpc", "enqueue_agent_request");
  await assert.rejects(finishBatch(db.client, scan.kind, scan, "a", counts, batch), /Could not save/);
  const status = async () => asScan(await current(db.client, scan.kind));
  const pending = await status();
  assert.equal(pending.status, "pending");
  assert.equal(pending.completed_at, null);
  assert.equal("next_batch" in pending, false);
  db.recover();
  await recoverBatches(db.client);
  await recoverBatches(db.client);
  const [next] = await claimFor(db.client, { id: "b" }, [scan.kind]);
  assert.deepEqual(next.payload, { total_ai: 2, ...counts, batch, last_id: "second" });
  await finishBatch(db.client, scan.kind, next, "b", { found: 1, processed: 2 }, []);
  await recoverBatches(db.client);
  assert.equal(db.rows("agent_requests").length, 2);
  assert.equal((await status()).status, "completed");
});

for (const kind of ["AI_SENTINEL_SCAN", "BLANK_THUMB_CLEANUP"]) test(`a retried ${kind} report cannot finish the same agent's next batch`, async () => {
  const { db, scan } = await start(kind);
  const report = (...ids) => heldBatch(db.client, "a", kind, ids.map((asset_id) => ({ asset_id })));
  assert.equal((await report("first")).id, scan.id);
  await finishBatch(db.client, kind, scan, "a", { processed: 1 }, [{ id: "second" }]);
  const [next] = await claimFor(db.client, { id: "a" }, [kind]);
  const writes = db.writes.length;
  assert.equal(await report("first"), null);
  assert.equal(db.writes.length, writes);
  assert.equal((await report("second")).id, next.id);
});
