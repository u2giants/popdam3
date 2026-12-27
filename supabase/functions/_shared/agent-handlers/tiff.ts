import type {
  ClaimStoredScanReply,
  ClaimTiffJobReply,
  ClaimTiffReinspectReply,
  CompleteTiffJobRequest,
  CompleteTiffReinspectRequest,
  OkReply,
  ReportTiffScanReply,
  ReportTiffScanRequest,
} from "../agent-contract.ts";
import { RequestError } from "../request-error.ts";
import { err, json } from "../http.ts";
import { okOrThrow } from "../db-result.ts";
import { isExcludedRelativePath } from "../path-filters.ts";
import type { Database, Json } from "../typed-client.ts";
import { serviceClient } from "../service-client.ts";
import {
  hasParentSegment,
  optionalString,
  requireCanonicalRelativePath,
  requireCount,
  requireExactString,
  requireString,
  requireTimestamp,
} from "../validators.ts";

type TiffJobUpdate = Database["public"]["Tables"]["tiff_optimization_queue"]["Update"];
/** The reported fields that are also columns, with the agent contract's types. */
type ReportedColumns<Request> = Pick<Request, Extract<keyof Request, keyof TiffJobUpdate>>;

type ScannedTiff = ReportTiffScanRequest["files"][number];

/** The agent sends 100 at a time. */
const TIFF_SCAN_MAX_FILES = 1000;
const TIFF_JOB_MAX_BATCH = 50;
const TIFF_REINSPECT_MIN_BATCH = 1;
const TIFF_REINSPECT_MAX_BATCH = 200;
const TIFF_REINSPECT_DEFAULT_BATCH = 50;

// ── Route: claim-tiff-scan ──────────────────────────────────────────

export async function handleClaimTiffScan(_body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();

  const { data: row, error } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "TIFF_SCAN_REQUEST")
    .maybeSingle();

  if (error) return err(error.message, 500);

  const req = (row?.value as Record<string, unknown> | undefined) ?? undefined;
  if (!req || req.status !== "pending") {
    return json<ClaimStoredScanReply>({ ok: true, request: null });
  }

  if (req.target_agent_id && req.target_agent_id !== agentId) {
    return json<ClaimStoredScanReply>({ ok: true, request: null });
  }

  const claimed = {
    ...req,
    status: "claimed" as const,
    claimed_by: agentId,
    claimed_at: new Date().toISOString(),
  };

  const { error: claimErr } = await db.from("admin_config").upsert(
    {
      key: "TIFF_SCAN_REQUEST",
      value: claimed,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "key" },
  );

  if (claimErr) return err(claimErr.message, 500);

  return json<ClaimStoredScanReply>({ ok: true, request: claimed });
}

// ── Route: report-tiff-scan ─────────────────────────────────────────

function checkedTiff(file: unknown): ScannedTiff {
  if (!file || typeof file !== "object") throw new RequestError("Each file must be an object");
  const f = file as Record<string, unknown>;
  const relativePath = requireCanonicalRelativePath(f, "relative_path");
  if (hasParentSegment(relativePath)) throw new RequestError("relative_path must stay inside the scanned folder");
  return {
    relative_path: relativePath,
    filename: requireExactString(f, "filename"),
    file_size: requireCount(f, "file_size"),
    file_modified_at: requireTimestamp(f, "file_modified_at"),
    file_created_at: f.file_created_at ? requireTimestamp(f, "file_created_at") : null,
    compression_type: optionalString(f, "compression_type") ?? "unknown",
  };
}

/** The agent stops the scan when its files are refused, so the request must not stay claimed. */
async function markTiffScanFailed(db: ReturnType<typeof serviceClient>, sessionId: string | null) {
  const { error } = await db.from("admin_config").upsert({
    key: "TIFF_SCAN_REQUEST",
    value: { status: "error", request_id: sessionId, error: "Some files could not be saved. Start the scan again." },
    updated_at: new Date().toISOString(),
  }, { onConflict: "key" });
  if (error) console.error("report-tiff-scan could not mark the scan as failed:", error.code);
}

export async function handleReportTiffScan(body: Record<string, unknown>) {
  const sessionId = optionalString(body, "session_id");
  const done = body.done === true;
  const scanError = optionalString(body, "error");
  const scanStatus = optionalString(body, "status");

  // Accept progress counters from agent
  const progressCounters = body.progress as Record<string, unknown> | undefined;

  if (progressCounters != null && (typeof progressCounters !== "object" || Array.isArray(progressCounters))) {
    return err("progress must be an object");
  }
  if (!Array.isArray(body.files)) return err("files must be an array");
  if (body.files.length > TIFF_SCAN_MAX_FILES) return err(`files must hold at most ${TIFF_SCAN_MAX_FILES}`);

  const db = serviceClient();

  // If agent is just reporting status (claimed / error), update config
  if (scanStatus === "claimed" && sessionId) {
    okOrThrow(
      await db.from("admin_config").upsert({
        key: "TIFF_SCAN_REQUEST",
        value: {
          status: "claimed",
          request_id: sessionId,
          claimed_at: new Date().toISOString(),
        },
        updated_at: new Date().toISOString(),
      }),
      "the scan request",
    );
    return json<ReportTiffScanReply>({ ok: true, status: "claimed" });
  }

  let files: ScannedTiff[];
  try {
    files = body.files.map(checkedTiff);
  } catch (e) {
    await markTiffScanFailed(db, sessionId);
    throw e;
  }

  // Upsert files in batches
  const CHUNK = 200;
  let inserted = 0;
  for (let i = 0; i < files.length; i += CHUNK) {
    const chunk = files.slice(i, i + CHUNK);
    const rows = chunk
      .filter((f) => !isExcludedRelativePath(f.relative_path))
      .map((f) => ({ ...f, status: "scanned", scan_session_id: sessionId }));

    const { error } = await db.from("tiff_optimization_queue")
      .upsert(rows, { onConflict: "relative_path", ignoreDuplicates: false });
    if (error) {
      await markTiffScanFailed(db, sessionId);
      okOrThrow({ error }, "the TIFF files");
    }
    inserted += rows.length;
  }

  // Update progress on every batch (not just when done)
  if (sessionId && !done) {
    const progressUpdate: Record<string, unknown> = {
      status: "claimed",
      request_id: sessionId,
      claimed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      files_reported_so_far: inserted,
    };
    if (progressCounters) {
      progressUpdate.progress = progressCounters;
    }
    // Progress only; the files themselves are saved.
    const { error } = await db.from("admin_config").upsert({
      key: "TIFF_SCAN_REQUEST",
      value: progressUpdate as NonNullable<Json>,
      updated_at: new Date().toISOString(),
    }, { onConflict: "key" });
    if (error) console.error("report-tiff-scan could not save progress:", error.code);
  }

  // If done, mark scan request as completed (or failed)
  if (done && sessionId) {
    const finalValue: Record<string, unknown> = {
      status: scanError ? "error" : "completed",
      request_id: sessionId,
      completed_at: new Date().toISOString(),
      total_files: inserted,
    };
    if (scanError) finalValue.error = scanError;
    if (progressCounters) finalValue.progress = progressCounters;
    okOrThrow(
      await db.from("admin_config").upsert({
        key: "TIFF_SCAN_REQUEST",
        value: finalValue as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      }),
      "the scan request",
    );
  }

  return json<ReportTiffScanReply>({ ok: true, inserted });
}

// ── Route: claim-tiff-job ───────────────────────────────────────────

/** Only the bridge agent works on the main file server; the second server's copy never flows back (#2543). */
export async function handleClaimTiffJob(body: Record<string, unknown>, agentId: string, agentType: string) {
  if (agentType !== "bridge") return json<ClaimTiffJobReply>({ ok: true, jobs: [] });
  const db = serviceClient();

  if (body.after_start === true) {
    // The agent gets its unfinished job back first: it may have to put the original back.
    const left = await db.from("tiff_optimization_queue")
      .select("id, relative_path, filename, file_size, file_modified_at, file_created_at, mode")
      .eq("status", "processing").eq("claimed_by", agentId).limit(1).maybeSingle();
    if (left.error) return err(left.error.message, 500);
    if (left.data) {
      return json<ClaimTiffJobReply>({ ok: true, jobs: [{ ...left.data, mode: left.data.mode ?? "process" }], interrupted: true });
    }
  }
  const batchSize = typeof body.batch_size === "number" ? Math.min(Math.max(Math.trunc(body.batch_size), 1), TIFF_JOB_MAX_BATCH) : 1;

  const { data, error } = await db.rpc("claim_tiff_jobs", {
    p_agent_id: agentId,
    p_batch_size: batchSize,
  });

  if (error) return err(error.message, 500);
  if (data && data.length > 0) return json<ClaimTiffJobReply>({ ok: true, jobs: data });

  // The database function hands out compression only, so a queued delete is taken here.
  const next = await db.from("tiff_optimization_queue").select("id").eq("status", "queued_delete").limit(1).maybeSingle();
  if (next.error) return err(next.error.message, 500);
  if (!next.data) return json<ClaimTiffJobReply>({ ok: true, jobs: [] });
  const claimed = await db.from("tiff_optimization_queue")
    .update({ status: "processing", mode: "delete", claimed_by: agentId, claimed_at: new Date().toISOString() })
    .eq("id", next.data.id)
    .eq("status", "queued_delete")
    .select("id, relative_path, filename, file_size, file_modified_at, file_created_at");
  if (claimed.error) return err(claimed.error.message, 500);
  return json<ClaimTiffJobReply>({ ok: true, jobs: claimed.data.map((job) => ({ ...job, mode: "delete" })) });
}

export async function handleClaimTiffReinspect(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const batchSize = typeof body.batch_size === "number"
    ? Math.min(Math.max(Math.trunc(body.batch_size), TIFF_REINSPECT_MIN_BATCH), TIFF_REINSPECT_MAX_BATCH)
    : TIFF_REINSPECT_DEFAULT_BATCH;

  const { data: row, error: reqErr } = await db
    .from("admin_config")
    .select("value")
    .eq("key", "TIFF_REINSPECT_REQUEST")
    .maybeSingle();

  if (reqErr) return err(reqErr.message, 500);

  const req = (row?.value as Record<string, unknown> | undefined) ?? undefined;
  if (!req || (req.status !== "pending" && req.status !== "claimed")) {
    return json<ClaimTiffReinspectReply>({ ok: true, jobs: [], done: true });
  }

  const nowIso = new Date().toISOString();
  const currentStatus = req.status as string;
  const claimedBy = typeof req.claimed_by === "string" ? req.claimed_by : null;

  if (currentStatus === "pending") {
    const { error: claimErr } = await db.from("admin_config").upsert({
      key: "TIFF_REINSPECT_REQUEST",
      value: {
        ...req,
        status: "claimed",
        claimed_by: agentId,
        claimed_at: nowIso,
      },
      updated_at: nowIso,
    }, { onConflict: "key" });
    if (claimErr) return err(claimErr.message, 500);
  } else if (claimedBy && claimedBy !== agentId) {
    return json<ClaimTiffReinspectReply>({ ok: true, jobs: [], done: false });
  }

  const requestedIds = Array.isArray(req.ids) ? (req.ids.filter((v): v is string => typeof v === "string" && v.length > 0)) : [];
  const lastId = typeof req.last_id === "string" && req.last_id.length > 0 ? req.last_id : null;
  const processedCount = typeof req.processed_count === "number" ? req.processed_count : 0;

  let query = db.from("tiff_optimization_queue")
    .select("id, relative_path")
    .eq("status", "completed")
    .order("id", { ascending: true })
    .limit(batchSize);

  if (requestedIds.length > 0) query = query.in("id", requestedIds);
  if (lastId) query = query.gt("id", lastId);

  const { data: jobs, error: jobsErr } = await query;
  if (jobsErr) return err(jobsErr.message, 500);

  if (!jobs || jobs.length === 0) {
    const { error: doneErr } = await db.from("admin_config").upsert({
      key: "TIFF_REINSPECT_REQUEST",
      value: {
        ...req,
        status: "completed",
        completed_at: nowIso,
        processed_count: processedCount,
      },
      updated_at: nowIso,
    }, { onConflict: "key" });
    if (doneErr) return err(doneErr.message, 500);
    return json<ClaimTiffReinspectReply>({ ok: true, jobs: [], done: true });
  }

  const newLastId = jobs[jobs.length - 1].id;
  const { error: progErr } = await db.from("admin_config").upsert({
    key: "TIFF_REINSPECT_REQUEST",
    value: {
      ...req,
      status: "claimed",
      claimed_by: agentId,
      claimed_at: nowIso,
      processed_count: processedCount + jobs.length,
      last_id: newLastId,
    },
    updated_at: nowIso,
  }, { onConflict: "key" });
  if (progErr) return err(progErr.message, 500);

  return json<ClaimTiffReinspectReply>({ ok: true, jobs, done: false });
}

export async function handleCompleteTiffReinspect(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const success = body.success === true;
  const db = serviceClient();

  const updates: ReportedColumns<CompleteTiffReinspectRequest> & TiffJobUpdate = {
    processed_at: new Date().toISOString(),
  };

  if (success) {
    if (body.new_file_modified_at != null) updates.new_file_modified_at = requireTimestamp(body, "new_file_modified_at");
    // Null is an answer: the file has no creation date.
    if (body.new_file_created_at === null) updates.new_file_created_at = null;
    else if (body.new_file_created_at !== undefined) updates.new_file_created_at = requireTimestamp(body, "new_file_created_at");
    updates.error_message = null;
  } else {
    updates.error_message = optionalString(body, "error") || "Timestamp re-inspection failed";
  }

  const { error } = await db.from("tiff_optimization_queue")
    .update(updates)
    .eq("id", jobId)
    .eq("status", "completed");

  if (error) return err(error.message, 500);
  return json<OkReply>({ ok: true });
}

// ── Route: complete-tiff-job ────────────────────────────────────────

export async function handleCompleteTiffJob(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const success = body.success === true;
  const errorMsg = optionalString(body, "error");
  const db = serviceClient();

  // The file stays compressed whether or not its kept original could go.
  const updates: ReportedColumns<CompleteTiffJobRequest> & TiffJobUpdate = {
    status: success || body.mode === "delete" ? "completed" : "failed",
    processed_at: new Date().toISOString(),
    error_message: errorMsg || null,
  };

  if (success) {
    if (body.new_file_size != null) updates.new_file_size = requireCount(body, "new_file_size");
    if (body.new_filename != null) updates.new_filename = requireExactString(body, "new_filename");
    if (body.new_file_modified_at != null) updates.new_file_modified_at = requireTimestamp(body, "new_file_modified_at");
    if (body.new_file_created_at != null) updates.new_file_created_at = requireTimestamp(body, "new_file_created_at");
    if (body.original_backed_up != null) updates.original_backed_up = body.original_backed_up === true;
    if (body.original_deleted != null) updates.original_deleted = body.original_deleted === true;
    if (body.file_size != null) updates.file_size = requireCount(body, "file_size"); // update original size if changed
  }

  const { error } = await db.from("tiff_optimization_queue")
    .update(updates)
    .eq("id", jobId);

  if (error) return err(error.message, 500);
  return json<OkReply>({ ok: true });
}
