/**
 * Issue 2058: the exact order of outside actions, and the exact fields of every
 * save, for each stage of tick(). `set` lists only what a save changes relative
 * to the stored state, so an added, lost or altered field fails here.
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { awaitsNotSubmittedReset, forgetSubmissionState, holdsAcceptedAcknowledgement, holdsSubmissionReceipt, rememberSubmissionReceipt, saveAcceptedAcknowledgement, tick } from "./operation-loop.js";
import { ASSET, BATCH_MODEL, iso, job, proof, world, type World } from "./operation-loop-trace-harness.js";
import type { OpState } from "./types.js";

const CLEANUP = "cleanup-mega-group-tags";
const CLEANUP_CALL = "cleanup_mega_group_tags_batch";
const REBUILD = "rebuild-style-groups";
const TAG = "ai-tag-all";

const op = (extra: Partial<OpState> = {}): OpState => ({
  status: "running", run_id: "r1", cursor: 0, progress: {}, started_at: iso(-60_000), updated_at: iso(-1_000), state_revision: 3, ...extra,
});
const tagOp = (extra: Partial<OpState> = {}) => op({ params: { asset_ids: [ASSET] }, ...extra });
const cleanupProgress = (groups: number) => ({ groups_processed: groups, tags_deleted: 0, characters_deleted: 0, metadata_cleared: 0 });
const cleaned = (done: boolean, next: string | null) => [{ done, next_cursor: next, ...cleanupProgress(1) }];
const dbError = (message: string) => ({ status: 400, body: { message } });
const noTagProgress = { tagged: 0, skipped: 0, failed: 0, visual_analysis_unavailable: 0, image_unusable: 0, total: 0, failure_samples: [], skip_samples: [] };
const usableAsset = [{ id: ASSET, filename: "a.ai", relative_path: "a/a.ai", status: "pending", thumbnail_url: "https://example.test/a.jpg" }];

async function round(w: World): Promise<unknown[]> {
  await tick();
  return w.take();
}
function tagging(t: TestContext, ops: Record<string, OpState>): World {
  t.after(() => forgetSubmissionState(TAG));
  forgetSubmissionState(TAG);
  const w = world(t, ops);
  w.tables.assets = () => usableAsset;
  return w;
}
function providerPosts(trace: unknown[]) { return trace.filter((entry) => entry === "provider POST").length; }

// ── Before the batch loop ────────────────────────────────────────────────────

test("a failed maintenance check does not stop the round; a failed load does", async (t) => {
  const w = world(t, { [CLEANUP]: op() });
  w.advance(10 * 60_000); // past the automatic-tagging check interval of earlier tests
  w.ops[CLEANUP].updated_at = new Date().toISOString();
  w.rpc[CLEANUP_CALL] = () => dbError("boom");
  w.failConfigRead = (key) => key === "AUTO_TAG_NEW_FILES";
  assert.equal((await round(w)).length, 3, "load, handler call, save");
  w.ops[CLEANUP] = op({ updated_at: new Date().toISOString() });
  w.failConfigRead = (key) => key === "BULK_OPERATIONS";
  assert.deepEqual(await round(w), ["load"]);
});

test("a stale run is marked interrupted at its revision and not dispatched", async (t) => {
  const w = world(t, { [CLEANUP]: op({ updated_at: iso(-600_001), auto_resume_attempts: 1 }) });
  assert.deepEqual(await round(w), ["load", {
    save: CLEANUP, guard: "rev 3", set: {
      status: "interrupted", interruption_reason_code: "stale_run", error: "No progress for 10+ minutes — marked as stale",
      next_auto_resume_at: iso(30_000), updated_at: iso(),
    },
  }]);
});

test("a run exactly ten minutes old is not stale", async (t) => {
  const w = world(t, { [CLEANUP]: op({ updated_at: iso(-600_000) }) });
  w.rpc[CLEANUP_CALL] = () => dbError("boom");
  assert.equal((await round(w))[1], `${CLEANUP_CALL} from start`);
});

test("a refused stale save keeps the original state, which then runs", async (t) => {
  const w = world(t, { [CLEANUP]: op({ updated_at: iso(-600_001) }) });
  w.refuse = (_key, state) => state.interruption_reason_code === "stale_run" ? "revision_conflict" : undefined;
  w.rpc[CLEANUP_CALL] = () => cleaned(true, null);
  const trace = await round(w);
  assert.equal((trace[1] as { refused: string }).refused, "revision_conflict");
  assert.equal(trace[2], `${CLEANUP_CALL} from start`);
  assert.equal(w.ops[CLEANUP].status, "completed");
});

const interrupted = (extra: Partial<OpState> = {}) => op({ status: "interrupted", interruption_reason_code: "gateway_timeout", next_auto_resume_at: iso(-1), ...extra });

test("a due interruption resumes at its revision and runs in the same round", async (t) => {
  const w = world(t, { [CLEANUP]: interrupted({ cursor: 0, auto_resume_attempts: 9 }) });
  w.rpc[CLEANUP_CALL] = () => dbError("boom");
  assert.deepEqual(await round(w), ["load", {
    save: CLEANUP, guard: "rev 3", set: {
      status: "running", auto_resume_attempts: 10, last_auto_resume_at: iso(), updated_at: iso(), dropped: ["next_auto_resume_at"],
    },
  }, `${CLEANUP_CALL} from start`, {
    save: CLEANUP, guard: "if running, rev 4", set: {
      status: "failed", interruption_reason_code: "unknown", error: "boom", last_successful_cursor: 0, progress: cleanupProgress(0),
    },
  }]);
});

test("resuming stops at the attempt limit, for a user stop, before its time and for permanent reasons", async (t) => {
  const w = world(t, {
    [CLEANUP]: interrupted({ auto_resume_attempts: 10 }),
    "op-user-stop": interrupted({ interruption_reason_code: "user_stop" }),
    "op-not-due": interrupted({ next_auto_resume_at: iso(1) }),
    "op-permanent": interrupted({ interruption_reason_code: "unknown" }),
    "op-bad-cursor": interrupted({ cursor: "x" }),
  });
  assert.deepEqual(await round(w), ["load"]);
});

test("only one operation per lane resumes, and a refused resume runs nothing", async (t) => {
  const w = world(t, { [CLEANUP]: interrupted(), "relink-orphaned-assets": interrupted() });
  w.refuse = () => "revision_conflict";
  const trace = await round(w);
  assert.deepEqual(trace.map((entry) => (entry as { save?: string }).save ?? entry), ["load", CLEANUP]);
  assert.equal(w.ops[CLEANUP].status, "interrupted");
});

test("parallel tagging yields to queued grouping with one save and ends the round", async (t) => {
  const w = world(t, { "ai-tag-parallel": op({ cursor: 7 }), [REBUILD]: op({ status: "queued" }), "op-queued": op({ status: "queued" }) });
  assert.deepEqual(await round(w), ["load", {
    save: "ai-tag-parallel", guard: "if running, rev 3", set: { status: "queued", queue_position: Number.MAX_SAFE_INTEGER, updated_at: iso() },
  }]);
});

test("a refused yield leaves tagging alone and still promotes and runs unrelated work", async (t) => {
  const w = world(t, { "ai-tag-parallel": op({ cursor: 7, updated_at: iso(-9_000) }), [REBUILD]: op({ status: "queued" }), "op-queued": op({ status: "queued" }) });
  w.refuse = (key) => key === "ai-tag-parallel" ? "revision_conflict" : undefined;
  assert.deepEqual(await round(w), ["load", {
    save: "ai-tag-parallel", guard: "if running, rev 3", refused: "revision_conflict",
    set: { status: "queued", queue_position: Number.MAX_SAFE_INTEGER, updated_at: iso() },
  }, {
    save: "op-queued", guard: "rev 3", set: { status: "running", started_at: iso(), updated_at: iso() },
  }, {
    save: "op-queued", guard: "if running, rev 4", set: {
      status: "failed", interruption_reason_code: "unknown", error: "Unknown operation: op-queued", last_successful_cursor: 0,
      progress: { ok: false, done: false, error: "Unknown operation: op-queued" },
    },
  }]);
});

test("queue promotion follows position then age, skips busy lanes and conflicts, and survives a refusal", async (t) => {
  const w = world(t, {
    [CLEANUP]: op({ updated_at: iso(-9_000) }), // running: holds the style-groups lane and runs first
    "relink-orphaned-assets": op({ status: "queued", queue_position: 1 }), // same lane as the running one
    "backfill-sku-names": op({ status: "queued", queue_position: 2 }),
    "erp-enrichment": op({ status: "queued", queue_position: 3 }), // conflicts with backfill-sku-names
    "op-newer": op({ status: "queued", updated_at: iso(-2_000) }),
    "op-older": op({ status: "queued", updated_at: iso(-3_000) }),
    "op-refused": op({ status: "queued", queue_position: 0 }),
  });
  w.refuse = (key) => key === "op-refused" ? "revision_conflict" : undefined;
  w.rpc[CLEANUP_CALL] = () => cleaned(true, null);
  const trace = await round(w);
  assert.deepEqual(trace.slice(0, 6).map((entry) => (entry as { save?: string }).save ?? entry),
    ["load", "op-refused", "backfill-sku-names", "op-older", "op-newer", `${CLEANUP_CALL} from start`]);
  assert.deepEqual(trace[2], { save: "backfill-sku-names", guard: "rev 3", set: { status: "running", started_at: iso(), updated_at: iso() } });
  assert.deepEqual(Object.entries(w.ops).filter(([, state]) => state.status === "queued").map(([key]) => key),
    ["relink-orphaned-assets", "erp-enrichment", "op-refused"]);
});

test("the least recently updated running operation is chosen", async (t) => {
  const w = world(t, { "op-recent": op({ updated_at: iso(-1_000) }), "op-oldest": op({ updated_at: iso(-5_000) }) });
  assert.deepEqual((await round(w)).map((entry) => (entry as { save?: string }).save ?? entry), ["load", "op-oldest"]);
});

test("ERP sorting waits one round after promotion so it starts on its new revision", async (t) => {
  const w = world(t, { "erp-classify": op({ status: "queued" }) });
  assert.equal((await round(w)).length, 2, "load and promotion only");
  assert.deepEqual(await round(w), ["load", "load", {
    save: "erp-classify", guard: "if running, rev 4", set: {
      cursor: 1, progress: { classified: 0, failed: 0, skipped_unclassifiable: 0, total: 0 }, auto_resume_attempts: 0, last_successful_cursor: 1,
    },
  }, {
    save: "erp-classify", guard: "if running, rev 5", set: { status: "completed", result_message: "AI-classified 0 items (0 unclassifiable)" },
  }]);
});

test("a running single-file retag is queued while parallel tagging runs", async (t) => {
  const single = `ai-tag-single-${ASSET}`;
  const w = world(t, { [single]: op({ updated_at: iso(-5_000) }), "ai-tag-parallel": op() });
  assert.deepEqual(await round(w), ["load", { save: single, guard: "if running, rev 3", set: { status: "queued", updated_at: iso() } }]);
});

test("a held acknowledgement is never dispatched again; it only heartbeats", async (t) => {
  const w = tagging(t, {});
  const leased = { submission_owner: "owner", lease_expires_at: iso(60_000), lease_proof: proof("held") };
  const claimed = tagOp({ external_job: job("submitting", leased) });
  const saved = await saveAcceptedAcknowledgement({
    opKey: TAG, claimed, leaseToken: "held", owner: "owner", attempts: 0,
    submitted: { ...claimed, external_job: job("pending", { ...leased, provider_batch_id: "batch-1" }) },
  }, async () => { throw new Error("connection lost"); }, async () => null);
  assert.deepEqual(saved, { saved: false, reason: "acknowledgement_save_unknown" });

  w.ops[TAG] = claimed;
  assert.deepEqual(await round(w), ["load"]);
  w.ops[TAG] = { ...claimed, updated_at: iso(-120_000) };
  assert.deepEqual(await round(w), ["load", "load", { save: TAG, guard: "if running, rev 3", set: { updated_at: iso() } }]);
  assert.equal(holdsAcceptedAcknowledgement(TAG), true);

  // The database turns out to hold the exact accepted job: the hold ends.
  w.ops[TAG] = { ...claimed, external_job: job("pending", { ...leased, provider_batch_id: "batch-1", next_poll_at: iso(10_000) }) };
  assert.equal(holdsAcceptedAcknowledgement(TAG), true, "a different stored job does not end the hold");
  w.ops[TAG] = { ...claimed, external_job: job("ambiguous_submission", { ...leased, provider_batch_id: "batch-1" }) };
  await round(w);
  assert.equal(holdsAcceptedAcknowledgement(TAG), true);
  w.ops[TAG] = { ...claimed, external_job: job("pending", { ...leased, provider_batch_id: "batch-1" }) };
  w.provider = () => ({ body: { id: "batch-1", status: "in_progress" } });
  assert.equal(providerPosts(await round(w)), 0);
  assert.equal(holdsAcceptedAcknowledgement(TAG), false);
});

test("an acknowledgement that can no longer be saved stops holding its job", async (t) => {
  const w = tagging(t, {});
  const claimed = tagOp({ external_job: job("submitting", { submission_owner: "owner", lease_expires_at: iso(60_000), lease_proof: proof("held") }) });
  await saveAcceptedAcknowledgement({
    opKey: TAG, claimed, leaseToken: "held", owner: "owner", attempts: 0,
    submitted: { ...claimed, external_job: job("pending", { provider_batch_id: "batch-1" }) },
  }, async () => { throw new Error("connection lost"); }, async () => null);
  w.ops[TAG] = claimed;
  w.advance(60_000);
  await round(w);
  assert.equal(holdsAcceptedAcknowledgement(TAG), false);
});

test("a lost submission is released at once and the run carries on by itself", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("ambiguous_submission") }) });
  w.rpc.reconcile_ambiguous_bulk_operation = (params) => {
    assert.equal(params.p_op_key, TAG);
    assert.equal(params.p_expected_revision, 3);
    const { external_job: _lost, ...rest } = w.ops[TAG];
    w.ops[TAG] = { ...rest, status: "interrupted", interruption_reason_code: "lost_submission", next_auto_resume_at: iso(), auto_resume_attempts: 0, state_revision: 4 };
    return { ok: true, basis: "lost_retry" };
  };
  assert.deepEqual(await round(w), ["load", "reconcile_ambiguous_bulk_operation from start"]);
  await round(w);
  assert.equal(w.ops[TAG].status, "running");
  assert.equal(w.ops[TAG].external_job?.phase, "prepared", "the same page is prepared again");
});

test("a lost submission that cannot be released does not stop other work", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("ambiguous_submission") }), [CLEANUP]: op({ updated_at: iso(-5_000) }) });
  w.rpc.reconcile_ambiguous_bulk_operation = () => dbError("boom");
  w.rpc[CLEANUP_CALL] = () => cleaned(true, null);
  await round(w);
  assert.equal(w.ops[CLEANUP].status, "completed");
});

test("an old job without a cursor fails and records its outcome", async (t) => {
  const error = "Operation state has no cursor and cannot be resumed safely";
  const { cursor: _none, ...legacy } = op();
  const w = world(t, { [REBUILD]: legacy });
  assert.deepEqual(await round(w), ["load", {
    save: REBUILD, guard: "if running", set: { status: "failed", interruption_reason_code: "legacy_format", error, updated_at: iso() },
  }, {
    history: {
      operation: REBUILD, run_id: "r1", status: "failed", source_status: "failed", error, reason_code: "legacy_format", progress: {},
      started_at: iso(-60_000), ended_at: iso(),
    },
  }]);
});

// ── Batches ──────────────────────────────────────────────────────────────────

test("batches save after each page and completion is a separate last save", async (t) => {
  const w = world(t, { [CLEANUP]: op({ error: "old", interruption_reason_code: "old", retry_page_size: 9, last_stage: "tag_write" }) });
  const pages = [cleaned(false, "a"), cleaned(false, null), cleaned(true, null)];
  w.rpc[CLEANUP_CALL] = () => pages.shift();
  assert.deepEqual(await round(w), ["load", `${CLEANUP_CALL} from start`, {
    save: CLEANUP, guard: "if running, rev 3", set: {
      cursor: "a", last_successful_cursor: "a", progress: cleanupProgress(1), updated_at: iso(),
      dropped: ["error", "interruption_reason_code", "retry_page_size", "last_stage"],
    },
  }, `${CLEANUP_CALL} from a`, {
    save: CLEANUP, guard: "if running, rev 4", set: { progress: cleanupProgress(2) },
  }, `${CLEANUP_CALL} from a`, {
    save: CLEANUP, guard: "if running, rev 5", set: { progress: cleanupProgress(3) },
  }, {
    save: CLEANUP, guard: "if running, rev 6", set: {
      status: "completed",
      result_message: "Cleaned 3 mega-groups: 0 tags deleted, 0 characters removed, 0 assets metadata cleared",
    },
  }]);
});

test("a numeric cursor with no next page advances by one, and a missing run id is created", async (t) => {
  const { run_id: _none, ...unnamed } = op({ cursor: 6 });
  const w = world(t, { [CLEANUP]: unnamed });
  w.rpc[CLEANUP_CALL] = () => cleaned(true, null);
  const trace = await round(w);
  assert.deepEqual(trace[2], {
    save: CLEANUP, guard: "if running, rev 3", set: { run_id: "i", cursor: 7, last_successful_cursor: 7, progress: cleanupProgress(1), updated_at: iso() },
  });
  assert.equal(w.ops[CLEANUP].status, "completed");
});

test("a turn ends after fifty saved batches, checking for a stop before every tenth", async (t) => {
  const w = world(t, { [CLEANUP]: op() });
  w.rpc[CLEANUP_CALL] = () => cleaned(false, null);
  const trace = await round(w);
  assert.equal(trace.filter((entry) => entry === `${CLEANUP_CALL} from start`).length, 50);
  assert.deepEqual(trace.flatMap((entry, index) => entry === "load" ? [index] : []), [0, 21, 42, 63, 84]);
  assert.equal(trace.length, 105);
  assert.equal(w.ops[CLEANUP].status, "running");
  assert.equal(w.ops[CLEANUP].cursor, 50);
});

test("a stop seen at the tenth-batch check ends the turn; a failed check does not", async (t) => {
  const w = world(t, { [CLEANUP]: op() });
  let saves = 0;
  w.rpc[CLEANUP_CALL] = () => cleaned(saves >= 11, null);
  w.afterSave = () => { if (++saves === 10) w.failConfigRead = (key) => key === "BULK_OPERATIONS"; };
  assert.equal((await round(w)).at(-1) !== "load", true);
  assert.equal(w.ops[CLEANUP].status, "completed", "a failed read is not a stop");

  w.failConfigRead = undefined;
  w.ops[CLEANUP] = op();
  saves = 0;
  w.rpc[CLEANUP_CALL] = () => cleaned(false, null);
  w.afterSave = (key) => { if (++saves === 10) w.ops[key].status = "interrupted"; };
  const trace = await round(w);
  // The tenth save was applied before the stop; the check that follows it ends the turn.
  assert.equal(trace.length, 22);
  assert.equal(trace.at(-1), "load");
  assert.equal(w.ops[CLEANUP].status, "interrupted");
});

test("an outside stop during a batch refuses its save and nothing is saved after it", async (t) => {
  const w = world(t, { [CLEANUP]: op() });
  w.rpc[CLEANUP_CALL] = () => { w.ops[CLEANUP] = op({ status: "interrupted", interruption_reason_code: "user_stop" }); return cleaned(true, null); };
  const trace = await round(w);
  assert.equal(trace.length, 3);
  assert.equal((trace[2] as { refused: string }).refused, "status_mismatch");
  assert.equal(w.ops[CLEANUP].interruption_reason_code, "user_stop");
});

test("a failed batch is interrupted with a retry time when temporary and failed otherwise", async (t) => {
  const w = world(t, { [CLEANUP]: op({ cursor: "a", auto_resume_attempts: 2, retry_page_size: 5 }) });
  w.rpc[CLEANUP_CALL] = () => dbError("canceling statement due to statement timeout");
  const expected = (status: string, reason: string, error: string) => ({
    save: CLEANUP, guard: "if running, rev 3", set: {
      status, interruption_reason_code: reason, error, last_successful_cursor: "a", progress: cleanupProgress(0), updated_at: iso(),
    } as Record<string, unknown>,
  });
  const temporary = expected("interrupted", "statement_timeout", "canceling statement due to statement timeout");
  temporary.set.next_auto_resume_at = iso(60_000);
  assert.deepEqual((await round(w))[2], temporary);
  w.ops[CLEANUP] = op({ cursor: "a" });
  w.rpc[CLEANUP_CALL] = () => dbError("boom");
  assert.deepEqual((await round(w))[2], expected("failed", "unknown", "boom"));
});

test("a temporary failure at the attempt limit gets no retry time", async (t) => {
  const w = world(t, { [CLEANUP]: op({ auto_resume_attempts: 10 }) });
  w.rpc[CLEANUP_CALL] = () => dbError("503");
  await tick();
  assert.equal(w.ops[CLEANUP].status, "interrupted");
  assert.equal("next_auto_resume_at" in w.ops[CLEANUP], false);
});

test("a failed rebuild saves first and then records its outcome", async (t) => {
  const w = world(t, { [REBUILD]: op() });
  w.rpc.rebuild_style_groups_batch = () => dbError("boom");
  const trace = await round(w);
  assert.equal(trace.length, 4);
  const { set } = trace[2] as { set: Record<string, unknown> };
  assert.equal(set.status, "failed");
  assert.deepEqual(trace[3], {
    history: {
      operation: REBUILD, run_id: "r1", status: "failed", source_status: "failed", error: set.error, reason_code: "unknown",
      progress: set.progress, started_at: iso(-60_000), ended_at: iso(),
    },
  });
});

test("the automatic stop fails the run before the ordinary failure path", async (t) => {
  const w = world(t, { "op-unknown": op({ progress: { failed: 45, tagged: 5 } }) });
  assert.deepEqual(await round(w), ["load", {
    save: "op-unknown", guard: "if running, rev 3", set: {
      status: "failed", interruption_reason_code: "repeated_failure",
      error: "Auto-stopped: Failure rate 90% (45 failed out of 50 processed)", updated_at: iso(),
      progress: { failed: 45, tagged: 5, ok: false, done: false, error: "Unknown operation: op-unknown" },
    },
  }]);
});

test("a handler that throws is interrupted when temporary and failed otherwise, keeping progress", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ progress: { tagged: 4 } }) });
  w.tables.assets = () => dbError("statement timeout");
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 3", set: {
      status: "interrupted", interruption_reason_code: "statement_timeout", error: "Asset reload failed before submission: statement timeout",
      last_successful_cursor: 0, next_auto_resume_at: iso(15_000), updated_at: iso(),
    },
  }]);
  w.ops[TAG] = tagOp({ progress: { tagged: 4 } });
  w.tables.assets = () => dbError("boom");
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 3", set: {
      status: "failed", interruption_reason_code: "unknown", error: "Asset reload failed before submission: boom", last_successful_cursor: 0, updated_at: iso(),
    },
  }]);
});

test("waiting on outside work ends the turn after one saved batch", async (t) => {
  const w = world(t, { "rich-pdf-extract": op({ cursor: 5 }) });
  w.configs.RICH_PDF_PENDING_BATCH = { batch_id: "pdf-1", submitted_at: iso(-1_000), last_checked_at: iso(-1_000), cursor_after: 6, items: [{ asset_id: ASSET }] };
  assert.deepEqual(await round(w), ["load", {
    save: "rich-pdf-extract", guard: "if running, rev 3", set: {
      progress: { ok: true, done: false, processed: 0, batch_id: "pdf-1", batch_waiting: 1, nextOffset: 5 }, last_successful_cursor: 5, updated_at: iso(),
    },
  }]);
});

// ── Paid submissions ─────────────────────────────────────────────────────────

const claim = (rev: number) => ({ save: TAG, guard: `if running, rev ${rev}, claim 120s`, set: { external_job: { phase: "submitting" } } });

test("a paid batch is prepared, claimed, sent once, saved, polled and cleared in this order", async (t) => {
  const w = tagging(t, { [TAG]: tagOp() });
  w.provider = (method) => method === "POST" ? { body: { id: "batch-1", status: "validating" } } : { body: { id: "batch-1", status: "failed" } };
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 3", set: {
      progress: noTagProgress, last_stage: "state_persist", last_successful_cursor: 0, updated_at: iso(),
      external_job: {
        version: 1, provider: "openrouter", phase: "prepared", model: BATCH_MODEL, provider_pin: null, output_method: "json_schema",
        prepared_at: iso(), page_cursor: 0, next_cursor: 1, operation_done_after_clear: true,
        items: [{ asset_id: ASSET, custom_id: `a:${ASSET}:json_schema`, status: "prepared" }],
      },
    },
  }]);
  const submitted = await round(w);
  assert.deepEqual(submitted, ["load", claim(4), "provider POST", {
    save: TAG, guard: "if running, rev 5", set: {
      external_job: {
        phase: "pending", provider_batch_id: "batch-1", submitted_at: iso(), next_poll_at: iso(10_000), lease_token: "receipt-1",
        account_fingerprint: (submitted[3] as { set: { external_job: Record<string, unknown> } }).set.external_job.account_fingerprint,
        items: [{ asset_id: ASSET, custom_id: `a:${ASSET}:json_schema`, status: "submitted" }],
      },
    },
  }]);
  assert.equal(holdsSubmissionReceipt(TAG), false, "the one-time authority to send is used up");
  assert.deepEqual(await round(w), ["load"], "not yet due");
  w.advance(11_000);
  assert.deepEqual(await round(w), ["load", "provider GET", {
    save: TAG, guard: "if running, rev 6", set: {
      cursor: 1, updated_at: iso(11_000),
      progress: { ...noTagProgress, failed: 1, failure_samples: [{ at: iso(11_000), asset_id: ASSET, filename: "", relative_path: "", error: "Provider batch failed", reason_category: "provider_batch_terminal", seen: 1, batch_size: 1 }] },
      external_job: {
        phase: "completed", provider_status: "failed", last_checked_at: iso(11_000), lease_token: "receipt-1", dropped: ["next_poll_at"],
        items: [{ asset_id: ASSET, custom_id: `a:${ASSET}:json_schema`, status: "failed_terminal", error: "Provider batch failed" }],
      },
    },
  }, {
    save: TAG, guard: "if running, rev 7", set: { status: "completed", external_job: { lease_token: "receipt-1", clear_after_reconciliation: true } },
  }]);
  assert.equal(w.ops[TAG].external_job, undefined);
  assert.deepEqual(await round(w), ["load"]);
});

test("a rejected submission consumes its receipt; a reset that fails is retried without sending again", async (t) => {
  const w = tagging(t, { [TAG]: tagOp() });
  w.provider = () => ({ status: 400, body: { error: { code: 400, message: "bad request" } } });
  await round(w);
  w.rpc.reset_bulk_operation_submission_lease = () => dbError("upstream");
  await assert.rejects(tick(), /Submission lease reset refused: upstream/);
  const reset = { reset: TAG, rev: 5, reason: "provider_definitive_rejection", http: 400, receipt: "receipt-1" };
  assert.deepEqual(w.take(), ["load", claim(4), "provider POST", reset]);
  assert.deepEqual([holdsSubmissionReceipt(TAG), awaitsNotSubmittedReset(TAG)], [true, true]);
  delete w.rpc.reset_bulk_operation_submission_lease;
  assert.deepEqual(await round(w), ["load", reset, {
    save: TAG, guard: "if running, rev 6", set: {
      status: "failed", interruption_reason_code: "provider_definitive_rejection", error: "openrouter rejected the batch submission (HTTP 400)",
    },
  }]);
  assert.deepEqual([holdsSubmissionReceipt(TAG), awaitsNotSubmittedReset(TAG)], [false, false]);
});

test("an unclear submission is never sent again and is left to the database lease", async (t) => {
  const w = tagging(t, { [TAG]: tagOp() });
  w.provider = () => ({ status: 500, body: {} });
  await round(w);
  assert.deepEqual(await round(w), ["load", claim(4), "provider POST"]);
  assert.equal(holdsSubmissionReceipt(TAG), false);
  assert.deepEqual(await round(w), ["load"], "waits for the lease to end");
  w.advance(121_000);
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 5, claim 120s", set: { updated_at: iso(121_000) }, refused: "ambiguous_submission",
  }]);
  assert.equal(w.ops[TAG].external_job?.phase, "submitting");
});

test("a claim held by another worker is not sent and is not retried before that lease ends", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("prepared", { submission_owner: "other", lease_expires_at: iso(60_000) }) }) });
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 3, claim 120s", set: { updated_at: iso(), external_job: { phase: "submitting" } }, refused: "lease_held",
  }]);
  assert.deepEqual(await round(w), ["load"]);
  assert.equal(holdsSubmissionReceipt(TAG), false);
});

test("a local failure before sending keeps the receipt, renews the lease and then sends once", async (t) => {
  const w = tagging(t, { [TAG]: tagOp() });
  w.provider = () => ({ body: { id: "batch-1", status: "validating" } });
  await round(w);
  w.leaseMs = 80_000; // too little to send, enough for another preparation
  assert.deepEqual(await round(w), ["load", claim(4)]);
  assert.equal(holdsSubmissionReceipt(TAG), true);
  w.leaseMs = 120_000;
  const trace = await round(w);
  assert.deepEqual(trace.slice(0, 3), ["load", { save: TAG, guard: "if running, rev 5, claim 120s", set: {} }, "provider POST"]);
  assert.equal(trace.length, 4);
  assert.equal(w.ops[TAG].external_job?.provider_batch_id, "batch-1");
  assert.equal(holdsSubmissionReceipt(TAG), false);
});

test("a submission whose lease can no longer cover a retry is reset as never sent", async (t) => {
  const w = tagging(t, { [TAG]: tagOp() });
  w.leaseMs = 80_000;
  await round(w); await round(w);
  w.advance(10_000);
  assert.deepEqual(await round(w), ["load", { reset: TAG, rev: 5, reason: "not_submitted", http: null, receipt: "receipt-1" }, {
    save: TAG, guard: "if running, rev 6", set: {
      status: "failed", interruption_reason_code: "provider_not_submitted", updated_at: iso(10_000),
      error: "Provider batch was never sent: Submission lease cannot cover another preparation attempt",
    },
  }]);
  assert.equal(holdsSubmissionReceipt(TAG), false);
});

test("a held receipt whose lease already ended is dropped without any save", async (t) => {
  const w = tagging(t, { [TAG]: tagOp() });
  w.leaseMs = 80_000;
  await round(w); await round(w);
  w.advance(80_000);
  assert.deepEqual(await round(w), ["load"]);
  assert.equal(holdsSubmissionReceipt(TAG), false);
});

test("a reset left half done by a crash is finished, never sent again", async (t) => {
  const marker = { last_definitive_rejection_at: iso(-5_000) };
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("prepared", { ...marker, last_definitive_rejection_status: 429 }) }) });
  const finished = (reason: string, error: string) => ["load", {
    save: TAG, guard: "if running, rev 3", set: { status: "failed", interruption_reason_code: reason, error, updated_at: iso() },
  }];
  rememberSubmissionReceipt(TAG, "used-up");
  assert.deepEqual(await round(w), finished("provider_definitive_rejection", "Provider rejected the batch submission (HTTP 429)"));
  assert.equal(holdsSubmissionReceipt(TAG), false, "nothing in memory survives a finished reset");
  w.ops[TAG] = tagOp({ external_job: job("prepared", { ...marker, last_definitive_rejection_reason: "not_submitted" }) });
  assert.deepEqual(await round(w), finished("provider_not_submitted", "Provider batch was never sent; the operation was failed for operator review"));
});

test("a failure on a saved provider job keeps the job and stops at the stored revision", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("pending") }) });
  const save = {
    save: TAG, guard: "if running, rev 3", set: {
      status: "interrupted", interruption_reason_code: "unknown", progress: noTagProgress, updated_at: iso(),
      error: "Pending provider job has no batch ID",
    },
  };
  w.refuse = () => "revision_conflict";
  await assert.rejects(tick(), /Protected provider failure save refused: revision_conflict/);
  assert.deepEqual(w.take(), ["load", { ...save, refused: "revision_conflict" }]);
  w.refuse = undefined;
  assert.deepEqual(await round(w), ["load", save]);
});

test("a failed poll of a reattached job is interrupted and keeps the job", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("pending", { provider_batch_id: "batch-1", account_fingerprint: "other-account" }) }) });
  w.provider = () => ({ status: 401, body: {} });
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 3, claim 120s", set: { updated_at: iso() },
  }, "provider GET", {
    save: TAG, guard: "if running", set: {
      status: "interrupted", interruption_reason_code: "unknown", last_successful_cursor: 0,
      error: "The OpenRouter API key changed since batch batch-1 was submitted; restore the original key in Settings to resume it",
    },
  }]);
  assert.equal(w.ops[TAG].external_job?.provider_batch_id, "batch-1");
});

test("a finished job is cleared once; a repeat is ignored and any other refusal is raised", async (t) => {
  const finished = () => tagOp({ external_job: job("completed", { provider_batch_id: "batch-1", lease_expires_at: iso(-5_000) }) });
  const w = tagging(t, { [TAG]: finished() });
  const save = {
    save: TAG, guard: "if running, rev 3",
    set: { status: "completed", cursor: 1, progress: noTagProgress, updated_at: iso(), external_job: { clear_after_reconciliation: true } },
  };
  w.refuse = () => "already_cleared";
  assert.deepEqual(await round(w), ["load", { ...save, refused: "already_cleared" }]);
  w.refuse = () => "revision_conflict";
  await assert.rejects(tick(), /Protected provider state save refused: revision_conflict/);
  w.take();
  w.refuse = undefined;
  assert.deepEqual(await round(w), ["load", save]);
  assert.equal(w.ops[TAG].external_job, undefined);
});

test("asking to drop a live provider job fails the run visibly instead", async (t) => {
  const w = tagging(t, { [TAG]: tagOp({ external_job: job("prepared") }) });
  w.tables.assets = () => [];
  assert.deepEqual(await round(w), ["load", {
    save: TAG, guard: "if running, rev 3", set: {
      status: "failed", interruption_reason_code: "protected_external_job_clear_refused", updated_at: iso(),
      progress: { ...noTagProgress, skipped: 1 },
      error: "The batch handler asked to clear a live provider job; the operation was failed for operator review instead of stalling",
    },
  }]);
  assert.equal(w.ops[TAG].external_job?.phase, "prepared");
});
