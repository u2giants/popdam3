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
import { type AgentRequest, claimFor, claimScan, finish, heldBy, progress, renewScanReport } from "../agent-requests.ts";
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
  return json<ClaimStoredScanReply>({ ok: true, request: await claimScan(serviceClient(), agentId, "TIFF_SCAN") as ClaimStoredScanReply["request"] });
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

type Db = ReturnType<typeof serviceClient>;

/** The agent stops the scan when its files are refused, so the request must end too. */
async function markTiffScanFailed(db: Db, request: AgentRequest, agentId: string) {
  try {
    await finish(db, request, { id: agentId }, { error: "Some files could not be saved. Start the scan again." });
  } catch (e) {
    console.error("report-tiff-scan could not mark the scan as failed:", (e as Error).message);
  }
}

export async function handleReportTiffScan(body: Record<string, unknown>, agentId: string) {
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

  const request = await renewScanReport(db, agentId, "TIFF_SCAN", sessionId);
  if (!request) return err("This agent no longer holds the TIFF scan.", 409);
  if (scanStatus === "claimed") {
    return json<ReportTiffScanReply>({ ok: true, status: "claimed" });
  }

  let files: ScannedTiff[];
  try {
    files = body.files.map(checkedTiff);
  } catch (e) {
    await markTiffScanFailed(db, request, agentId);
    throw e;
  }

  // Upsert files in batches
  const CHUNK = 200;
  let inserted = 0;
  for (let i = 0; i < files.length; i += CHUNK) {
    if (i > 0 && !await progress(db, request, { id: agentId })) return err("This agent no longer holds the TIFF scan.", 409);
    const chunk = files.slice(i, i + CHUNK);
    const rows = chunk
      .filter((f) => !isExcludedRelativePath(f.relative_path))
      .map((f) => ({ ...f, status: "scanned", scan_session_id: request.id }));

    const { error } = await db.from("tiff_optimization_queue")
      .upsert(rows, { onConflict: "relative_path", ignoreDuplicates: false });
    if (error) {
      await markTiffScanFailed(db, request, agentId);
      okOrThrow({ error }, "the TIFF files");
    }
    inserted += rows.length;
  }

  if (done) {
    await finish(
      db,
      request,
      { id: agentId },
      scanError ? { error: scanError } : { result: { total_files: inserted, ...(progressCounters ? { progress: progressCounters } : {}) } },
    );
  } else {
    // Progress only; the files themselves are saved.
    try {
      await progress(db, request, { id: agentId }, { files_reported_so_far: inserted, progress: progressCounters ?? {} });
    } catch (e) {
      console.error("report-tiff-scan could not save progress:", (e as Error).message);
    }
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

  // Each question takes the next files, so the same request is asked for many times.
  const agent = { id: agentId };
  const held = await heldBy(db, agent, "TIFF_REINSPECT");
  const request = held ?? (await claimFor(db, agent, ["TIFF_REINSPECT"]))[0];
  if (!request) return json<ClaimTiffReinspectReply>({ ok: true, jobs: [], done: true });

  const requestedIds = Array.isArray(request.payload.ids) ? request.payload.ids as string[] : [];
  const lastId = held?.progress?.last_id;
  const processedCount = Number(held?.progress?.processed_count) || 0;

  let query = db.from("tiff_optimization_queue")
    .select("id, relative_path")
    .eq("status", "completed")
    .order("id", { ascending: true })
    .limit(batchSize);

  if (requestedIds.length > 0) query = query.in("id", requestedIds);
  if (typeof lastId === "string") query = query.gt("id", lastId);

  const { data: jobs, error: jobsErr } = await query;
  if (jobsErr) return err(jobsErr.message, 500);

  if (!jobs || jobs.length === 0) {
    await finish(db, request, agent, { result: { processed_count: processedCount } });
    return json<ClaimTiffReinspectReply>({ ok: true, jobs: [], done: true });
  }

  // Cancelled in the meantime: no more files.
  const next = { processed_count: processedCount + jobs.length, last_id: jobs[jobs.length - 1].id };
  if (!await progress(db, request, agent, next)) return json<ClaimTiffReinspectReply>({ ok: true, jobs: [], done: true });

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
