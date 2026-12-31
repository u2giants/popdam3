import { RequestError } from "../request-error.ts";
/**
 * Style guides (PopSG): the crawl, the previews and the PDF text.
 */
import type {
  ClaimSgRenderReply,
  ClaimStyleGuideCrawlReply,
  ClaimStyleGuidePdfTextReply,
  CompleteStyleGuideCrawlReply,
  CompleteStyleGuidePdfTextReply,
  CompleteStyleGuidePdfTextRequest,
  OkReply,
  StyleGuideFile,
  TranscribeReply,
} from "../agent-contract.ts";
import { claimFor, finish, heldBy, progress, renewScanReport, takeNightlyCrawl } from "../agent-requests.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { claimPopSgPdfs } from "../popsg-pdf-reread.ts";
import { assertPopSgPdfVisionLease, validatePopSgPdfPage } from "../popsg-pdf-vision.ts";
import { serviceClient } from "../service-client.ts";
import { parseCrawlSeenCount, parseCrawlUpsertIds } from "../sg-crawl-replies.ts";
import {
  buildSgCrawlCompletionUpdate,
  buildSgIngestCompletionUpdate,
  hasMoreSgSearchDocuments,
  runScheduledSgRefresh,
  SG_REFRESH_TIMEOUT_RETRY_MS,
  SG_SCHEDULED_REFRESH_RETRY_MS,
  shouldRetrySgRefreshTimeout,
} from "../sg-crawl-state.ts";
import { failExhaustedSgRenderJobs, persistSgRenderCompletion, SG_RENDER_MAX_ATTEMPTS } from "../sg-render-completion.ts";
import { talentLikenessFromFilename } from "../talent-likeness.ts";
import type { Json } from "../typed-client.ts";
import {
  hasParentSegment,
  objectList,
  optionalCount,
  optionalString,
  optionalText,
  requireCanonicalRelativePath,
  requireExactString,
  requireString,
  requireText,
  stringList,
} from "../validators.ts";
import { logIndexedWriteResult } from "./indexed-write-log.ts";
import { transcribeConfiguredPdfPage } from "./pdf-pages.ts";
import { quotesFailedCompletion } from "./render-reports.ts";
import { readRequest } from "./stored-config.ts";

const MAX_FUTURE_FILE_DATE_MS = 24 * 60 * 60 * 1000;

/**
 * Extensions PopSG will store. Allow-list on purpose: unrenderable files
 * (fonts, web/code, archives, video, 3D, office docs, temp files) never enter
 * the library. Keep in sync with INGESTABLE_EXTENSIONS in the bridge agent's
 * style-guide-crawler and the SQL render allow-list in queue_sg_render_jobs*.
 */
const SG_INGESTABLE_EXTENSIONS = new Set([
  "ai",
  "psd",
  "eps",
  "pdf",
  "tif",
  "tiff",
  "jpg",
  "jpeg",
  "png",
]);

// ── Route: claim-style-guide-crawl ──────────────────────────────────

/** What every PopSG user sees of the crawl. The Windows agent's PDF run reads it too. */
async function saveCrawlProgress(db: ReturnType<typeof serviceClient>, value: Record<string, unknown>): Promise<void> {
  okOrThrow(
    await db.from("admin_config").upsert({ key: "STYLE_GUIDE_CRAWL_PROGRESS", value: value as NonNullable<Json>, updated_at: new Date().toISOString() }),
    "the crawl progress",
  );
}

/** The check-in mostly took the request already; then this only gives the crawl's folders. */
export async function handleClaimStyleGuideCrawl(agentId: string) {
  const db = serviceClient();

  let request = await heldBy(db, { id: agentId }, "STYLE_GUIDE_CRAWL");
  if (!request) {
    if ((await readRequest(db, "STYLE_GUIDE_CRAWL_REQUEST"))?.status === "pending") await takeNightlyCrawl(db);
    await claimFor(db, { id: agentId }, ["STYLE_GUIDE_CRAWL"]);
    request = await heldBy(db, { id: agentId }, "STYLE_GUIDE_CRAWL");
  }
  if (!request) return json<ClaimStyleGuideCrawlReply>({ ok: true, run_id: null });

  const rootsRow = rowOrThrow(
    await db
      .from("admin_config")
      .select("value")
      .eq("key", "STYLE_GUIDE_SCAN_ROOTS")
      .maybeSingle(),
    "the style guide folders",
  );
  const roots = (rootsRow?.value as string[]) || [];

  // A crawl that stopped halfway goes on in the same run: only one crawl is open at a
  // time, so a run that began after the request was made belongs to it.
  const last = rowOrThrow(
    await db.from("style_guide_crawl_runs").select("id, started_at").eq("status", "running").eq("agent_id", agentId)
      .order("started_at", { ascending: false }).limit(1).maybeSingle(),
    "the crawl",
  );
  const resumed = !!last?.started_at && Date.parse(last.started_at) >= Date.parse(request.created_at);
  const run = resumed ? last : rowOrThrow(
    await db
      .from("style_guide_crawl_runs")
      .insert({
        status: "running",
        agent_id: agentId,
        roots_scanned: roots,
        started_at: new Date().toISOString(),
      })
      .select("id")
      .single(),
    "the crawl",
  );
  if (!run) return err("Could not start the crawl", 500);

  await progress(db, request, { id: agentId }, { run_id: run.id });
  await saveCrawlProgress(db, { status: "running", request_id: request.id });

  console.log(`[claim-style-guide-crawl] Agent ${agentId} claimed crawl, run_id=${run.id}`);
  return json<ClaimStyleGuideCrawlReply>({ ok: true, run_id: run.id, roots, ...(resumed ? { resumed } : {}) });
}

// ── Route: complete-style-guide-crawl ───────────────────────────────

/**
 * thumbnail_url and thumbnail_error are left out on purpose: the crawl knows nothing of
 * previews, and storing them would replace each preview with null on every crawl.
 */
type CrawledFile = Required<Omit<StyleGuideFile, "thumbnail_url" | "thumbnail_error">>;

function checkedGuideFile(f: Record<string, unknown>): CrawledFile {
  const relativePath = requireCanonicalRelativePath(f, "relative_path");
  if (hasParentSegment(relativePath)) throw new RequestError("relative_path must stay inside the crawled folder");
  const reportedModifiedAt = optionalString(f, "modified_at");
  const modifiedAt = Date.parse(reportedModifiedAt ?? "") <= Date.now() + MAX_FUTURE_FILE_DATE_MS ? reportedModifiedAt : null;
  if (reportedModifiedAt && !modifiedAt) {
    console.error("[complete-style-guide-crawl] Quarantined invalid future file date", {
      relative_path: relativePath,
      reported_modified_at: reportedModifiedAt,
    });
  }
  return {
    root_label: requireExactString(f, "root_label"),
    relative_path: relativePath,
    directory_path: requireExactString(f, "directory_path"),
    filename: requireExactString(f, "filename"),
    // A name of only signs or spaces leaves nothing in these two.
    basename_no_ext: requireText(f, "basename_no_ext"),
    normalized_name: requireText(f, "normalized_name"),
    file_extension: optionalText(f, "file_extension"),
    property_folder: optionalText(f, "property_folder"),
    style_guide_folder: optionalText(f, "style_guide_folder"),
    normalized_style_guide_folder: optionalText(f, "normalized_style_guide_folder"),
    size_bytes: optionalCount(f, "size_bytes") || null,
    modified_at: modifiedAt,
  };
}

export async function handleCompleteStyleGuideCrawl(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const runId = optionalString(body, "run_id");
  const files = objectList(body, "files");
  const done = body.done === true;
  const crawlError = optionalString(body, "error");
  const inaccessibleRoots = stringList(body, "inaccessible_roots");
  const finalFileCount = optionalCount(body, "total_files") ?? 0;

  if (!runId) return err("run_id is required");

  const request = await renewScanReport(db, agentId, "STYLE_GUIDE_CRAWL", runId);
  if (!request) return err("This agent no longer holds the crawl.", 409);
  /** Ends the request, and shows how the crawl ended. */
  const endRequest = async (failure?: string) => {
    const figures = { files_found: finalFileCount, inaccessible_roots: inaccessibleRoots };
    if (failure) await progress(db, request, { id: agentId }, { run_id: runId, ...figures });
    await saveCrawlProgress(db, {
      status: failure ? "failed" : "completed",
      request_id: request.id,
      completed_at: new Date().toISOString(),
      files_found: finalFileCount,
      ...(failure ? { error: failure } : {}),
    });
    await finish(db, request, { id: agentId }, failure ? { error: failure } : { result: figures });
  };

  // Server-side guard: PopSG only stores files it can render a preview for.
  // Mirrors INGESTABLE_EXTENSIONS in apps/bridge-agent/src/style-guide-crawler.ts
  // so an older agent build cannot reintroduce unrenderable files.
  const ingestable = files.filter((f) => {
    const ext = typeof f.file_extension === "string" ? f.file_extension.toLowerCase() : "";
    return SG_INGESTABLE_EXTENSIONS.has(ext);
  });
  if (ingestable.length !== files.length) {
    console.warn("[complete-style-guide-crawl] Dropped unrenderable files", {
      run_id: runId,
      dropped: files.length - ingestable.length,
      received: files.length,
    });
  }

  // Upsert files in batch
  if (ingestable.length > 0) {
    // One bad file refuses the message, before anything is saved.
    const rows = ingestable.map(checkedGuideFile).map((file) => ({
      ...file,
      // Licensor "With Likeness" / "No Likeness" file naming only; NULL otherwise (#132).
      has_talent_likeness: talentLikenessFromFilename(file.filename),
    }));

    // popdam3#804: the RPC writes a file row only when its content changed (or
    // it returns active) and records "seen by this run" in a side table, so an
    // unchanged file costs no row rewrite and no snapshot rebuild. It returns
    // every crawled row's id; reconcile reads the side table.
    const { data: upsertedRows, error: upsertErr } = await db
      .rpc("upsert_style_guide_crawl_files", { p_run_id: runId, p_rows: rows });
    const fileIds = parseCrawlUpsertIds(upsertedRows);
    logIndexedWriteResult("public.style_guide_files", "crawl-upsert", rows.length, upsertErr ? 0 : fileIds?.length ?? null);

    if (upsertErr) {
      console.error("[complete-style-guide-crawl] Upsert error:", upsertErr);
      return err(`File upsert failed: ${upsertErr.message}`, 500);
    }

    if (fileIds === null) return err("File upsert returned an invalid reply", 500);

    // Queue render jobs for this batch progressively (don't wait until crawl done)
    if (fileIds.length > 0) {
      const { error: queueErr } = await db.rpc("queue_sg_render_jobs_by_ids", { p_file_ids: fileIds });
      if (queueErr) {
        console.warn("[complete-style-guide-crawl] SG render queue error (non-fatal):", queueErr.message);
      }
    }
  }

  if (done) {
    const { data: runData, error: runErr } = await db
      .from("style_guide_crawl_runs")
      .select("roots_scanned, ingest_completed_at")
      .eq("id", runId)
      .single();
    if (runErr || !runData) return err(`Could not load crawl state: ${runErr?.message ?? "run not found"}`, 500);
    const rootsScanned = (runData?.roots_scanned as string[] | null) || [];
    // Continuation calls must keep the first ingest timestamp: it anchors the
    // bounded retry window for a timed-out matview refresh step.
    const ingestCompletedAt = (runData?.ingest_completed_at as string | null) ?? new Date().toISOString();
    const inaccessibleRootSet = new Set(inaccessibleRoots);
    const accessibleRoots = rootsScanned.filter((root) => !inaccessibleRootSet.has(root));
    const rootLabels = [...new Set(rootsScanned.map((root) => root.split("/").filter(Boolean).pop() || root))];
    let acceptedFileCount = 0;
    for (const rootLabel of rootLabels) {
      const { data: count, error: acceptedCountErr } = await db
        .rpc("count_style_guide_crawl_seen", { p_root_label: rootLabel, p_run_id: runId });
      if (acceptedCountErr) {
        console.error("[complete-style-guide-crawl] Could not count accepted files:", acceptedCountErr.message);
        return err(`Could not count accepted crawl files: ${acceptedCountErr.message}`, 500);
      }
      const seenCount = parseCrawlSeenCount(count);
      if (seenCount === null || !Number.isSafeInteger(acceptedFileCount + seenCount)) {
        return err("Could not count accepted crawl files: invalid reply", 500);
      }
      acceptedFileCount += seenCount;
    }
    const zeroFileCrawl = finalFileCount === 0;
    const effectiveCrawlError = crawlError ||
      (zeroFileCrawl
        ? inaccessibleRoots.length > 0
          ? `Style guide crawl found 0 files; inaccessible roots: ${inaccessibleRoots.join(", ")}`
          : "Style guide crawl found 0 files; stale cleanup skipped"
        : undefined);

    if (effectiveCrawlError) {
      okOrThrow(
        await db.from("style_guide_crawl_runs").update({
          status: "failed",
          lifecycle_state: "failed",
          error_message: effectiveCrawlError,
          completed_at: new Date().toISOString(),
          files_found: finalFileCount,
          ...(inaccessibleRoots.length ? { inaccessible_roots: inaccessibleRoots } : {}),
        }).eq("id", runId),
        "the crawl",
      );

      await endRequest(effectiveCrawlError);
    } else {
      // Persist the accepted ingest result before asking the database guard to
      // evaluate this run. The guard deliberately reads files_found from the
      // run row; leaving the default zero here makes a healthy crawl look empty.
      const { error: ingestStateErr } = await db.from("style_guide_crawl_runs").update(
        buildSgIngestCompletionUpdate(
          finalFileCount,
          acceptedFileCount,
          inaccessibleRoots,
          ingestCompletedAt,
        ),
      ).eq("id", runId);
      if (ingestStateErr) {
        console.error("[complete-style-guide-crawl] Could not persist ingest completion:", ingestStateErr.message);
        return err(`Could not persist crawl ingest completion: ${ingestStateErr.message}`, 500);
      }

      // ── Reconcile BEFORE completion ───────────────────────────────
      // shared-db migration 20260905104802 adds CHECK constraint
      // `style_guide_crawl_runs_completion_requires_reconcile`: a run may not be
      // written as status='completed' until BOTH reconcile_completed_at and
      // refresh_completed_at are set. So the order here is mandatory:
      //   1. request the database-side retire job (shared-db#3458) and poll; while work
      //      remains, return an additive continuation state so the bridge calls
      //      again instead of holding one Edge request open indefinitely,
      //   2. refresh the matviews WITH the run id (that is what stamps
      //      refresh_completed_at),
      //   3. only then mark the run completed.
      // Both RPCs are service-role only; `db` is serviceClient(), so the caller
      // key is correct.
      let reconcileOk = accessibleRoots.length > 0;
      let reconcileFailure: string | undefined = accessibleRoots.length > 0 ? undefined : "No accessible roots to reconcile; refusing to report completion";
      let reconcileAttentionRequired = false;

      // shared-db#3458: the retire step runs inside the database (pg_cron job
      // sg-reconcile-requested, 10 min budget) because PostgREST's 8 s ceiling
      // is exceeded right after the nightly ingest. Record the request once,
      // then poll the run row until the job finishes or the guard parks it.
      if (reconcileOk) {
        const reconcileRoots = [...new Set(accessibleRoots.map((root) => root.split("/").filter(Boolean).pop() || root))];
        const { data: rec, error: recErr } = await db
          .from("style_guide_crawl_runs")
          .select(
            "reconcile_requested_at, reconcile_completed_at, reconcile_job_error, lifecycle_state, guard_state, guard_reason, files_deactivated, stale_remaining",
          )
          .eq("id", runId)
          .single();
        if (recErr || !rec) return err(`Could not load reconcile state: ${recErr?.message ?? "run not found"}`, 500);
        if (!rec.reconcile_requested_at) {
          const { error: reqErr } = await db.rpc("request_sg_reconcile", { p_run_id: runId, p_root_labels: reconcileRoots });
          if (reqErr) return err(`Could not request reconcile: ${reqErr.message}`, 500);
          return json<CompleteStyleGuideCrawlReply>({ ok: true, state: "reconciling", retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS });
        }
        if (rec.lifecycle_state === "attention_required" || (rec.guard_state && rec.guard_state !== "ok")) {
          reconcileOk = false;
          reconcileAttentionRequired = true;
          reconcileFailure = `Reconcile guard "${rec.guard_state}" fired: ${rec.guard_reason ?? "no reason given"}`;
          logIndexedWriteResult("public.style_guide_files", "crawl-reconcile", null, null);
          console.error("[complete-style-guide-crawl]", reconcileFailure);
        } else if (rec.reconcile_job_error) {
          reconcileOk = false;
          reconcileFailure = `Reconcile failed: ${rec.reconcile_job_error}`;
          logIndexedWriteResult("public.style_guide_files", "crawl-reconcile", null, null);
          console.error("[complete-style-guide-crawl]", reconcileFailure);
        } else if (!rec.reconcile_completed_at) {
          return json<CompleteStyleGuideCrawlReply>({
            ok: true,
            state: "reconciling",
            retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS,
            counters: { deactivated: Number(rec.files_deactivated ?? 0), remaining: Number(rec.stale_remaining ?? 0) },
          });
        } else {
          const deactivated = Number(rec.files_deactivated ?? 0);
          logIndexedWriteResult("public.style_guide_files", "crawl-reconcile", deactivated, deactivated);
          console.log(`[complete-style-guide-crawl] Reconcile done in database: deactivated=${deactivated}`);
        }
      }

      // The existing scheduler owns aggregate refresh. Require success after
      // this crawl's reconciliation boundary, then drain bounded search slices.
      if (reconcileOk) {
        const searchBatchSize = 5000;
        const refresh = await runScheduledSgRefresh(
          runId,
          searchBatchSize,
          async (args) => await db.rpc("await_style_guide_matview_refresh", args),
          async (args) => await db.rpc("refresh_style_guide_matviews", args),
        );
        if (refresh.pending) {
          const { error } = await db.from("style_guide_crawl_runs").update({ lifecycle_state: "refreshing" }).eq("id", runId);
          if (error) return err(`Could not persist scheduled-refresh wait: ${error.message}`, 500);
          return json<CompleteStyleGuideCrawlReply>({ ok: true, state: "refreshing", retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS });
        }
        if (
          refresh.error && refresh.failedStep === "search" && shouldRetrySgRefreshTimeout(refresh.error, refresh.refreshedAt ?? ingestCompletedAt, Date.now())
        ) {
          console.warn("[complete-style-guide-crawl]", "Bounded search refresh timed out; retrying");
          const { error: retryStateErr } = await db.from("style_guide_crawl_runs").update({
            lifecycle_state: "refreshing",
          }).eq("id", runId);
          if (retryStateErr) return err(`Could not persist refresh retry: ${retryStateErr.message}`, 500);
          return json<CompleteStyleGuideCrawlReply>({
            ok: true,
            state: "refreshing",
            retry_after_ms: SG_REFRESH_TIMEOUT_RETRY_MS,
            counters: { refresh_timeout_retries: 1 },
          });
        }
        if (refresh.error) {
          reconcileOk = false;
          reconcileFailure = `Matview refresh step ${refresh.failedStep} failed: ${refresh.error}`;
          console.error("[complete-style-guide-crawl]", reconcileFailure);
        } else {
          const synced = refresh.synced;
          if (hasMoreSgSearchDocuments(synced, searchBatchSize)) {
            const { error: continuationErr } = await db.from("style_guide_crawl_runs").update({
              lifecycle_state: "refreshing",
              refresh_completed_at: null,
            }).eq("id", runId);
            if (continuationErr) {
              return err(`Could not persist search refresh continuation: ${continuationErr.message}`, 500);
            }
            return json<CompleteStyleGuideCrawlReply>({
              ok: true,
              state: "refreshing",
              retry_after_ms: 1_000,
              counters: { search_documents_synced: synced },
            });
          }
        }
      }

      if (!reconcileOk) {
        // Completion was not earned. Record the run as failed with the reason
        // rather than attempting a write the database would reject anyway.
        okOrThrow(
          await db.from("style_guide_crawl_runs").update({
            status: "failed",
            lifecycle_state: reconcileAttentionRequired ? "attention_required" : "failed",
            error_message: reconcileFailure,
            completed_at: new Date().toISOString(),
            files_found: finalFileCount,
            ...(inaccessibleRoots.length ? { inaccessible_roots: inaccessibleRoots } : {}),
          }).eq("id", runId),
          "the crawl",
        );

        await endRequest(reconcileFailure ?? "The crawl could not be completed.");

        console.log(
          `[complete-style-guide-crawl] Run ${runId} done=${done}, files=${finalFileCount}, error=${reconcileFailure}`,
        );
        return json<CompleteStyleGuideCrawlReply>({
          ok: true,
          state: reconcileAttentionRequired ? "attention_required" : "failed",
          error: reconcileFailure,
        });
      }

      const { error: completeErr } = await db.from("style_guide_crawl_runs").update(
        buildSgCrawlCompletionUpdate(
          finalFileCount,
          inaccessibleRoots,
          new Date().toISOString(),
        ),
      ).eq("id", runId);
      if (completeErr) {
        console.error("[complete-style-guide-crawl] Completion update failed:", completeErr.message);
        return err(`Crawl completion failed: ${completeErr.message}`, 500);
      }

      await endRequest();
    }
    console.log(
      `[complete-style-guide-crawl] Run ${runId} done=${done}, files=${finalFileCount}, error=${effectiveCrawlError || "none"}`,
    );
  }

  return json<CompleteStyleGuideCrawlReply>({ ok: true, ...(done ? { state: "completed" } : {}) });
}

// ── Route: claim-sg-render ───────────────────────────────────────

export async function handleClaimSgRender(_body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();

  // Jobs whose last attempt died with the agent are never reclaimed; fail them
  // so they surface in PopSG. A sweep problem must not stop claiming.
  const sweepNow = new Date().toISOString();
  const sweep = await failExhaustedSgRenderJobs(
    {
      listExhausted: (maxAttempts, now, limit) =>
        db.from("style_guide_render_queue")
          .select("id, style_guide_file_id, attempts")
          .eq("status", "claimed")
          .lt("lease_expires_at", now)
          .gte("attempts", maxAttempts)
          .order("created_at")
          .limit(limit),
      failIfStillExpired: (id, fields, now) =>
        db.from("style_guide_render_queue").update(fields, { count: "exact" })
          .eq("id", id).eq("status", "claimed").lt("lease_expires_at", now),
      recordFileError: (id, message) =>
        db.from("style_guide_files").update({ thumbnail_error: message }, { count: "exact" }).eq("id", id).is("thumbnail_url", null),
    },
    sweepNow,
  );
  if (sweep.failed.length) console.warn(`[claim-sg-render] failed ${sweep.failed.length} exhausted job(s): ${sweep.failed.join(", ")}`);
  if (sweep.error) console.error(`[claim-sg-render] exhausted-job sweep: ${sweep.error}`);

  const { data, error } = await db.rpc("claim_sg_render_jobs", {
    p_agent_id: agentId,
    p_batch_size: 1,
    p_max_attempts: SG_RENDER_MAX_ATTEMPTS,
  });
  if (error) {
    console.error("[claim-sg-render] RPC error:", error);
    return err(`claim_sg_render_jobs failed: ${error.message}`, 500);
  }

  const jobs = data as Array<{ id: string; style_guide_file_id: string }> | null;
  if (!jobs || jobs.length === 0) return json<ClaimSgRenderReply>({ ok: true, job: null });

  const row = jobs[0];

  // Fetch file metadata needed by the agent. A failed read leaves the job claimed; it is
  // claimed again when its lease expires.
  const fileRow = rowOrThrow(
    await db
      .from("style_guide_files")
      .select("relative_path, file_extension, filename")
      .eq("id", row.style_guide_file_id)
      .maybeSingle(),
    "the claimed style guide file",
  );

  if (!fileRow) {
    // Mark job failed so it doesn't stay claimed
    okOrThrow(
      await db.from("style_guide_render_queue").update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: "File record not found",
      }).eq("id", row.id),
      "the style guide render job",
    );
    return json<ClaimSgRenderReply>({ ok: true, job: null });
  }

  return json<ClaimSgRenderReply>({
    ok: true,
    job: {
      job_id: row.id,
      style_guide_file_id: row.style_guide_file_id,
      relative_path: fileRow.relative_path,
      file_type: (fileRow.file_extension || "").toLowerCase().replace(/^\./, ""),
      filename: fileRow.filename,
    },
  });
}

// ── Route: complete-sg-render ────────────────────────────────────

export async function handleCompleteSgRender(body: Record<string, unknown>) {
  const db = serviceClient();
  const jobId = optionalString(body, "job_id");
  const success = body.success === true;
  const thumbnailUrl = optionalString(body, "thumbnail_url") ?? undefined;
  const errorMsg = optionalString(body, "error") ?? undefined;

  if (!jobId) return err("job_id is required");

  const now = new Date().toISOString();

  if (quotesFailedCompletion(success, errorMsg)) return json<OkReply>({ ok: true });

  const jobRow = rowOrThrow(
    await db
      .from("style_guide_render_queue")
      .select("id, style_guide_file_id")
      .eq("id", jobId)
      .maybeSingle(),
    "the style guide render job",
  );

  if (!jobRow) {
    console.warn("[complete-sg-render] Job not found:", jobId);
    return json<OkReply>({ ok: true });
  }

  const fileId = optionalString(body, "style_guide_file_id") ?? jobRow.style_guide_file_id;

  const outcome = await persistSgRenderCompletion(
    {
      updateFile: (id, fields) => db.from("style_guide_files").update(fields, { count: "exact" }).eq("id", id),
      updateJob: (id, fields) => db.from("style_guide_render_queue").update(fields, { count: "exact" }).eq("id", id),
      recordFileError: (id, message) =>
        db.from("style_guide_files").update({ thumbnail_error: message }, { count: "exact" }).eq("id", id).is("thumbnail_url", null),
    },
    { jobId, fileId, success, thumbnailUrl, errorMsg, now },
    {
      onRetry: (attempt, error, delayMs) =>
        console.warn(`[complete-sg-render] job=${jobId} write attempt ${attempt} failed, retrying in ${delayMs}ms:`, error.message),
    },
  );

  if (!outcome.ok) {
    console.error(`[complete-sg-render] job=${jobId} fileId=${fileId} ${outcome.error}`);
    return err(outcome.error, 500);
  }

  console.log(`[complete-sg-render] job=${jobId} status=${outcome.status} fileId=${fileId}`);
  return json<OkReply>({ ok: true });
}

// ── Routes: dedicated PopSG PDF text extraction ──────────────────────────────

export async function handleTranscribeStyleGuidePdfPage(body: Record<string, unknown>, agentId: string, agentType: string) {
  if (agentType !== "windows-render") return err("PopSG PDF transcription requires a Windows render agent", 403);
  const fileId = requireString(body, "style_guide_file_id");
  const identity = requireString(body, "content_identity");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fileId) || !/^[0-9a-f]{32}$/i.test(identity)) {
    return err("Invalid PopSG PDF content identity", 400);
  }
  try {
    validatePopSgPdfPage(body.image_base64);
  } catch (error) {
    return err((error as Error).message, 400);
  }
  const db = serviceClient();
  const [
    { data: lease, error: leaseError },
    { data: file, error: fileError },
  ] = await Promise.all([
    db.from("style_guide_pdf_text").select("status,claimed_by,claim_expires_at,content_identity,extracted_text")
      .eq("style_guide_file_id", fileId).maybeSingle(),
    db.from("style_guide_files").select("is_active,file_extension").eq("id", fileId).maybeSingle(),
  ]);
  if (leaseError || fileError) return err("PopSG PDF transcription eligibility could not be verified", 503);
  if (!file?.is_active || !["pdf", ".pdf"].includes(String(file.file_extension).toLowerCase())) {
    return err("PopSG PDF transcription requires an active PDF", 409);
  }
  try {
    assertPopSgPdfVisionLease(lease, agentId, identity);
  } catch (error) {
    return err((error as Error).message, 409);
  }
  // Read again with the file unchanged (the claim clears this text when the file moves):
  // the text already stored stands in for the cover, so a re-read is never paid for twice.
  const stored = lease?.extracted_text?.trim();
  if (stored) return json<TranscribeReply>({ ok: true, text: stored });
  const result = await transcribeConfiguredPdfPage(db, body);
  if (result instanceof Response) return result;
  // Completion still belongs to complete-style-guide-pdf-text. Return no
  // transcription against a claim that changed while the provider answered.
  const { data: current, error } = await db.from("style_guide_pdf_text")
    .select("status,claimed_by,claim_expires_at,content_identity").eq("style_guide_file_id", fileId).maybeSingle();
  if (error) return err("PopSG PDF content lease could not be rechecked", 503);
  try {
    assertPopSgPdfVisionLease(current, agentId, identity);
  } catch (error) {
    return err((error as Error).message, 409);
  }
  return json<TranscribeReply>({ ok: true, text: result.text });
}

export async function handleClaimStyleGuidePdfText(agentId: string, agentType: string, insidePages: boolean) {
  if (agentType !== "windows-render") return err("PopSG PDF extraction requires a Windows render agent", 403);
  const db = serviceClient();
  const [sg, dam] = (await Promise.all([
    readRequest(db, "POPSG_PDF_BACKFILL"),
    readRequest(db, "PDF_BACKFILL"),
  ])).map((request) => request ?? {});
  if (sg.status !== "running" || dam.status === "running") {
    return json<ClaimStyleGuidePdfTextReply>({ ok: true, jobs: [], status: dam.status === "running" ? "waiting_for_popdam" : String(sg.status ?? "idle") });
  }

  const jobs = await claimPopSgPdfs(db, agentId, insidePages);
  if (jobs.length === 0) {
    // Set-only atomic merge: never write back the stale counters read above.
    okOrThrow(
      await db.rpc("admin_config_apply_counters", {
        p_key: "POPSG_PDF_BACKFILL",
        p_increments: {},
        p_set: { status: "completed", completed_at: new Date().toISOString() },
      }),
      "POPSG_PDF_BACKFILL",
    );
  }
  return json<ClaimStyleGuidePdfTextReply>({ ok: true, jobs, status: jobs.length ? "running" : "completed" });
}

type GuideTextResult = CompleteStyleGuidePdfTextRequest["results"][number];

function checkedGuideText(result: Record<string, unknown>): Required<GuideTextResult> {
  const status = (["extracted", "failed", "skipped"] as const).find((known) => known === result.status);
  if (!status) throw new RequestError("status must be extracted, failed, or skipped");
  const terminalReason = optionalString(result, "terminal_reason");
  if (status !== "extracted" && !terminalReason) throw new RequestError("terminal_reason is required for failed or skipped results");
  return {
    style_guide_file_id: requireString(result, "style_guide_file_id"),
    content_identity: requireString(result, "content_identity"),
    status,
    extraction_method: optionalString(result, "extraction_method"),
    extracted_text: optionalString(result, "extracted_text"),
    page_count: optionalCount(result, "page_count"),
    terminal_reason: terminalReason,
  };
}

export async function handleCompleteStyleGuidePdfText(body: Record<string, unknown>) {
  const db = serviceClient();

  // Every item is checked before any is committed, so a bad item N cannot leave
  // items 1..N-1 committed behind a refusal.
  let results: Required<GuideTextResult>[];
  try {
    results = objectList(body, "results").map(checkedGuideText);
  } catch (error) {
    return err((error as Error).message, 400);
  }
  if (results.length === 0 || results.length > 10) return err("results must contain 1 to 10 items", 400);

  let accepted = 0;
  let refused = 0;
  for (const result of results) {
    const { data, error } = await db.rpc("complete_style_guide_pdf_text_v2", {
      p_style_guide_file_id: result.style_guide_file_id,
      p_content_identity: result.content_identity,
      p_status: result.status,
      // These three may be null; the generated type only knows "left out".
      p_method: result.extraction_method as string,
      p_page_count: result.page_count ?? undefined,
      p_text: result.status === "extracted" ? result.extracted_text as string : undefined,
      p_reason: result.terminal_reason as string,
    });
    if (error) return err(`complete_style_guide_pdf_text_v2 failed: ${error.message}`, 500);
    if (data === true) accepted++;
    else refused++;
  }

  // Atomic increment in the database (shared-db#4064): concurrent agents no longer
  // overwrite each other's counts (u2giants/popdam3#218).
  const { error: sgCfgErr } = await db.rpc("admin_config_apply_counters", {
    p_key: "POPSG_PDF_BACKFILL",
    p_increments: { processed: accepted, refused },
    p_set: { last_batch_at: new Date().toISOString() },
  });
  if (sgCfgErr) return err(`POPSG_PDF_BACKFILL progress update failed: ${sgCfgErr.message}`, 500);
  return json<CompleteStyleGuidePdfTextReply>({ ok: true, accepted, refused });
}
