import assert from "node:assert/strict";
import test from "node:test";
import { persistOpState, tick } from "./operation-loop.js";
import type { OpState } from "./types.js";

// All requests are intercepted; no running worker or database is involved.
test("conditional terminal saves cannot replace a concurrent user Stop", async () => {
  const original = globalThis.fetch;
  const key = "rebuild-style-groups";
  const stopped: OpState = { status: "interrupted", interruption_reason_code: "user_stop", run_id: "stop-race", cursor: 9 };
  const writes: Record<string, unknown>[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.hostname, "localhost");
    assert.ok(url.pathname.endsWith("/rpc/update_bulk_operation"));
    const params = JSON.parse(String(init?.body));
    writes.push(params);
    assert.equal(params.p_only_if_status, "running");
    return Response.json({ [key]: stopped });
  };
  try {
    for (const status of ["completed", "failed"] as const) {
      assert.equal(await persistOpState(key, { ...stopped, status }, { onlyIfRunning: true }), false);
    }
    assert.equal(writes.length, 2);
    assert.equal(stopped.status, "interrupted");
  } finally { globalThis.fetch = original; }
});

test("real tick does not record a terminal failure after a concurrent Stop refuses its save", async () => {
  const original = globalThis.fetch;
  const key = "rebuild-style-groups";
  const now = new Date().toISOString();
  // Missing legacy cursor drives a terminal failure without invoking a handler.
  const running: OpState = { status: "running", run_id: "legacy-stop-race", started_at: now, updated_at: now };
  const stopped: OpState = { ...running, status: "interrupted", interruption_reason_code: "user_stop" };
  let observed: OpState = running;
  let attempted = 0;
  const terminalCalls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "www.seafile.com" && url.pathname === "/en/download/") return new Response("");
    assert.equal(url.hostname, "localhost", `unexpected external request ${url.hostname}`);
    if (url.pathname.endsWith("/admin_config")) {
      const all: Record<string, unknown> = { BULK_OPERATIONS: { [key]: observed } };
      const filter = url.searchParams.get("key") ?? "";
      const keys = filter.startsWith("eq.") ? [filter.slice(3)] : filter.slice(4, -1).split(",");
      return Response.json(keys.filter(k => k in all).map(k => ({ key: k, value: all[k] })));
    }
    if (url.pathname.endsWith("/rpc/update_bulk_operation")) {
      const params = JSON.parse(String(init?.body));
      assert.equal(params.p_op_key, key);
      assert.equal(params.p_op_state.status, "failed");
      assert.equal(params.p_only_if_status, "running");
      attempted++;
      observed = stopped;
      return Response.json({ [key]: stopped });
    }
    // The independent deterministic style-guide lane performs this read-only RPC.
    if (url.pathname.endsWith("/rpc/get_style_guide_deterministic_tag_batch_v2")) return Response.json([]);
    // The automatic new-file tagging check is read-only too.
    if (url.pathname.endsWith("/rpc/get_ai_tag_candidates")) return Response.json([]);
    // The background look-ups that keep files equal to ColdLion are unrelated to this operation.
    if (url.pathname.endsWith("/admin-api") && /fill-missing-licensing|follow-coldlion/.test(String(init?.body))) return Response.json({ ok: true, done: true });
    // So is the daily look at which files a newer one replaced; it only reads here.
    if (url.pathname.endsWith("/rpc/list_computed_superseded")) return Response.json([]);
    if ((init?.method ?? "GET") !== "GET") terminalCalls.push(url.pathname);
    return Response.json([]);
  };
  try {
    await tick();
    await tick(); // A subsequent worker pass must not auto-resume a user Stop.
    assert.equal(attempted, 1);
    assert.deepEqual(terminalCalls, [], "refused save must not append a terminal history record or alert");
    assert.equal(stopped.status, "interrupted");
  } finally { globalThis.fetch = original; }
});

test("batch-error terminal failure save cannot replace a concurrent user Stop", async () => {
  const original = globalThis.fetch;
  const key = "no-such-operation"; // dispatch returns ok:false, driving the batch-error failure write
  const now = new Date().toISOString();
  const running: OpState = { status: "running", run_id: "batch-error-stop-race", cursor: 4, started_at: now, updated_at: now };
  const stopped: OpState = { ...running, status: "interrupted", interruption_reason_code: "user_stop" };
  let observed: OpState = running;
  let failureWrites = 0;
  const terminalCalls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname === "www.seafile.com" && url.pathname === "/en/download/") return new Response("");
    assert.equal(url.hostname, "localhost", `unexpected external request ${url.hostname}`);
    if (url.pathname.endsWith("/admin_config")) {
      const all: Record<string, unknown> = { BULK_OPERATIONS: { [key]: observed } };
      const filter = url.searchParams.get("key") ?? "";
      const keys = filter.startsWith("eq.") ? [filter.slice(3)] : filter.slice(4, -1).split(",");
      return Response.json(keys.filter(k => k in all).map(k => ({ key: k, value: all[k] })));
    }
    if (url.pathname.endsWith("/rpc/update_bulk_operation")) {
      const params = JSON.parse(String(init?.body));
      assert.equal(params.p_op_key, key);
      assert.equal(params.p_op_state.status, "failed");
      assert.equal(params.p_only_if_status, "running");
      failureWrites++;
      observed = stopped;
      assert.equal(params.p_expected_revision, 0);
      return Response.json({ ok: false, reason: "status_conflict", operation: stopped, state_revision: 0, lease_receipt_issued: false });
    }
    // The independent deterministic style-guide lane performs this read-only RPC.
    if (url.pathname.endsWith("/rpc/get_style_guide_deterministic_tag_batch_v2")) return Response.json([]);
    // The automatic new-file tagging check is read-only too.
    if (url.pathname.endsWith("/rpc/get_ai_tag_candidates")) return Response.json([]);
    if ((init?.method ?? "GET") !== "GET") terminalCalls.push(url.pathname);
    return Response.json([]);
  };
  try {
    await tick();
    await tick(); // A subsequent worker pass must not re-dispatch a user Stop.
    assert.equal(failureWrites, 1);
    assert.deepEqual(terminalCalls, [], "refused save must not append a terminal history record or alert");
    assert.equal(stopped.status, "interrupted");
  } finally { globalThis.fetch = original; }
});

// #863: an APPLIED terminal save must return true so the outcome row is
// recorded. The applied-check once hardcoded status === "running", so a
// successfully persisted "completed"/"failed" write read back as refused and
// silently skipped recordStyleGroupTerminalOutcome — the nightly rebuild
// stopped landing terminal rows on 2026-11-05.
test("an applied terminal save returns true and records its outcome", async () => {
  const original = globalThis.fetch;
  const key = "rebuild-style-groups";
  const writes: Record<string, unknown>[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.ok(url.pathname.endsWith("/rpc/update_bulk_operation"));
    const params = JSON.parse(String(init?.body));
    writes.push(params);
    assert.equal(params.p_only_if_status, "running");
    // The RPC applied the write: echo the persisted state back.
    return Response.json({ [key]: params.p_op_state });
  };
  try {
    for (const status of ["completed", "failed"] as const) {
      const terminal: OpState = { status, run_id: "applied-run", started_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      assert.equal(await persistOpState(key, terminal, { onlyIfRunning: true }), true);
    }
    assert.equal(writes.length, 2);
  } finally { globalThis.fetch = original; }
});
