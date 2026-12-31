/**
 * Style guides (PopSG): the crawl, the previews and the PDF text.
 */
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
import { optionalString, requireString } from "../validators.ts";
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
  if (!request) return json({ ok: true, run_id: null });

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
  return json({ ok: true, run_id: run.id, roots, ...(resumed ? { resumed } : {}) });
}

// ── Route: complete-style-guide-crawl ───────────────────────────────

export async function handleCompleteStyleGuideCrawl(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const runId = body.run_id as string;
  const files = (body.files as Record<string, unknown>[]) || [];
  const done = body.done === true;
  const totalFiles = body.total_files as number | undefined;
  const crawlError = body.error as string | undefined;
  const inaccessibleRoots = (body.inaccessible_roots as string[]) || [];
  const finalFileCount = totalFiles ?? 0;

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
    const rows = ingestable.map((f) => {
      const reportedModifiedAt = typeof f.modified_at === "string" ? f.modified_at : null;
      const parsedModifiedAt = reportedModifiedAt ? Date.parse(reportedModifiedAt) : Number.NaN;
      const modifiedAt = reportedModifiedAt && Number.isFinite(parsedModifiedAt) &&
          parsedModifiedAt <= Date.now() + MAX_FUTURE_FILE_DATE_MS
        ? reportedModifiedAt
        : null;
      if (reportedModifiedAt && !modifiedAt) {
        console.error("[complete-style-guide-crawl] Quarantined invalid future file date", {
          relative_path: f.relative_path,
          reported_modified_at: reportedModifiedAt,
        });
      }

      return {
        root_label: f.root_label as string,
        relative_path: f.relative_path as string,
        directory_path: f.directory_path as string,
        filename: f.filename as string,
        basename_no_ext: f.basename_no_ext as string,
        file_extension: (f.file_extension as string) || null,
        property_folder: (f.property_folder as string) || null,
        style_guide_folder: (f.style_guide_folder as string) || null,
        normalized_name: f.normalized_name as string,
        normalized_style_guide_folder: (f.normalized_style_guide_folder as string) || null,
        size_bytes: (f.size_bytes as number) || null,
        modified_at: modifiedAt,
        // Licensor "With Likeness" / "No Likeness" file naming only; NULL otherwise (#132).
        has_talent_likeness: talentLikenessFromFilename(f.filename as string),
        // thumbnail_url and thumbnail_error are intentionally omitted — the crawl agent
        // has no knowledge of render state. Including them would overwrite rendered
        // thumbnails with null on every crawl.
      };
    });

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
          return json({ ok: true, state: "reconciling", retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS });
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
          return json({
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
          return json({ ok: true, state: "refreshing", retry_after_ms: SG_SCHEDULED_REFRESH_RETRY_MS });
        }
        if (
          refresh.error && refresh.failedStep === "search" && shouldRetrySgRefreshTimeout(refresh.error, refresh.refreshedAt ?? ingestCompletedAt, Date.now())
        ) {
          console.warn("[complete-style-guide-crawl]", "Bounded search refresh timed out; retrying");
          const { error: retryStateErr } = await db.from("style_guide_crawl_runs").update({
            lifecycle_state: "refreshing",
          }).eq("id", runId);
          if (retryStateErr) return err(`Could not persist refresh retry: ${retryStateErr.message}`, 500);
          return json({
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
            return json({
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
        return json({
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

  return json({ ok: true, ...(done ? { state: "completed" } : {}) });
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
  if (!jobs || jobs.length === 0) return json({ ok: true, job: null });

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
    return json({ ok: true, job: null });
  }

  return json({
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
  const jobId = body.job_id as string;
  const success = body.success === true;
  const thumbnailUrl = body.thumbnail_url as string | undefined;
  const errorMsg = body.error as string | undefined;
  const fileId = body.style_guide_file_id as string | undefined;

  if (!jobId) return err("job_id is required");

  const now = new Date().toISOString();

  if (quotesFailedCompletion(success, errorMsg)) return json({ ok: true });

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
    return json({ ok: true });
  }

  const resolvedFileId = (fileId || jobRow.style_guide_file_id) as string;

  const outcome = await persistSgRenderCompletion(
    {
      updateFile: (id, fields) => db.from("style_guide_files").update(fields, { count: "exact" }).eq("id", id),
      updateJob: (id, fields) => db.from("style_guide_render_queue").update(fields, { count: "exact" }).eq("id", id),
      recordFileError: (id, message) =>
        db.from("style_guide_files").update({ thumbnail_error: message }, { count: "exact" }).eq("id", id).is("thumbnail_url", null),
    },
    { jobId, fileId: resolvedFileId || null, success, thumbnailUrl, errorMsg, now },
    {
      onRetry: (attempt, error, delayMs) =>
        console.warn(`[complete-sg-render] job=${jobId} write attempt ${attempt} failed, retrying in ${delayMs}ms:`, error.message),
    },
  );

  if (!outcome.ok) {
    console.error(`[complete-sg-render] job=${jobId} fileId=${resolvedFileId} ${outcome.error}`);
    return err(outcome.error, 500);
  }

  console.log(`[complete-sg-render] job=${jobId} status=${outcome.status} fileId=${resolvedFileId}`);
  return json({ ok: true });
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
  if (stored) return json({ ok: true, text: stored });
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
  return json({ ok: true, text: result.text });
}

export async function handleClaimStyleGuidePdfText(agentId: string, agentType: string, insidePages: boolean) {
  if (agentType !== "windows-render") return err("PopSG PDF extraction requires a Windows render agent", 403);
  const db = serviceClient();
  const [sg, dam] = (await Promise.all([
    readRequest(db, "POPSG_PDF_BACKFILL"),
    readRequest(db, "PDF_BACKFILL"),
  ])).map((request) => request ?? {});
  if (sg.status !== "running" || dam.status === "running") {
    return json({ ok: true, jobs: [], status: dam.status === "running" ? "waiting_for_popdam" : sg.status ?? "idle" });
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
  return json({ ok: true, jobs, status: jobs.length ? "running" : "completed" });
}

export async function handleCompleteStyleGuidePdfText(body: Record<string, unknown>) {
  const db = serviceClient();
  const results = Array.isArray(body.results) ? body.results as Record<string, unknown>[] : [];
  if (results.length === 0 || results.length > 10) return err("results must contain 1 to 10 items", 400);

  // Validate every item before committing any, so a bad item N cannot leave
  // items 1..N-1 committed behind a 400 response.
  for (const result of results) {
    const fileId = optionalString(result, "style_guide_file_id");
    const identity = optionalString(result, "content_identity");
    if (!fileId || !identity) return err("style_guide_file_id and content_identity are required", 400);
    const status = optionalString(result, "status");
    if (!status || !["extracted", "failed", "skipped"].includes(status)) {
      return err("status must be extracted, failed, or skipped", 400);
    }
    const terminalReason = optionalString(result, "terminal_reason");
    if (status !== "extracted" && !terminalReason) return err("terminal_reason is required for failed or skipped results", 400);
  }

  let accepted = 0;
  let refused = 0;
  for (const result of results) {
    const fileId = optionalString(result, "style_guide_file_id")!;
    const identity = optionalString(result, "content_identity")!;
    const status = optionalString(result, "status")!;
    const terminalReason = optionalString(result, "terminal_reason");
    const { data, error } = await db.rpc("complete_style_guide_pdf_text_v2", {
      p_style_guide_file_id: fileId,
      p_content_identity: identity,
      p_status: status,
      // These three may be null; the generated type only knows "left out".
      p_method: optionalString(result, "extraction_method") as string,
      p_page_count: typeof result.page_count === "number" ? result.page_count : undefined,
      p_text: status === "extracted" ? optionalString(result, "extracted_text") as string : undefined,
      p_reason: terminalReason as string,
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
  return json({ ok: true, accepted, refused });
}
