/**
 * The queue of product previews the Windows agent draws.
 */
import type { ClaimRenderReply, CompleteRenderReply, QueueRenderReply, RenderJob } from "../agent-contract.ts";
import { persistDamRenderCompletion } from "../dam-render-completion.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { knownDimensions, needsHiresRender, versionedPictureUrl } from "../hires-backfill.ts";
import { err, json } from "../http.ts";
import { isExcludedRelativePath, isJunkPrefix } from "../path-filters.ts";
import { serviceClient } from "../service-client.ts";
import { optionalCount, optionalNumber, optionalString, requireString } from "../validators.ts";
import { quotesFailedCompletion } from "./render-reports.ts";

const MAX_CLAIM_BATCH = 5;

const LEASE_DURATION_MINUTES = 5;

const MAX_RENDER_ATTEMPTS = 5;

const FAILED_RENDER_JOBS_BEFORE_GIVING_UP = 3;

// ── Route: queue-render ─────────────────────────────────────────────

export async function handleQueueRender(body: Record<string, unknown>) {
  const assetId = requireString(body, "asset_id");
  const _reason = optionalString(body, "reason") ?? "no_pdf_compat";

  const db = serviceClient();

  // Guard: reject files whose path matches the centralized exclusion filter
  const asset = rowOrThrow(
    await db
      .from("assets")
      .select("filename, relative_path, thumbnail_url, hires_url, width, height, quick_hash, thumbnail_error")
      .eq("id", assetId)
      .maybeSingle(),
    "the file to render",
  );

  if (asset) {
    // Check full relative_path against centralized filter
    if (isExcludedRelativePath(asset.relative_path)) {
      return json<QueueRenderReply>({ ok: true, job_id: null, skipped: true, reason: "excluded path" });
    }
    // Also catch junk filenames (resource forks, temp files)
    if (isJunkPrefix(asset.filename)) {
      return json<QueueRenderReply>({ ok: true, job_id: null, skipped: true, reason: "junk file" });
    }
    // Skip re-queuing if the asset already has a working thumbnail and needs no other render.
    // The Synology NAS periodically touches file mtimes (indexer/media service),
    // which causes check-changed to flag unchanged files as "changed", the bridge
    // re-defers them, and queueRender is called even though the prior completed
    // job already produced a valid thumbnail. This guard stops that loop. It must use
    // the change check's own rule, or files picked there are refused here forever (#2197).
    if (asset.thumbnail_url && !needsHiresRender(asset)) {
      return json<QueueRenderReply>({ ok: true, job_id: null, skipped: true, reason: "already_has_thumbnail" });
    }
  }

  // Idempotent: check for existing pending/claimed/processing job for this asset
  const existing = rowOrThrow(
    await db
      .from("render_queue")
      .select("id, status")
      .eq("asset_id", assetId)
      .in("status", ["pending", "claimed", "processing"])
      .limit(1)
      .maybeSingle(),
    "the file's open render job",
  );

  if (existing) {
    return json<QueueRenderReply>({ ok: true, job_id: existing.id, already_queued: true });
  }

  const { data, error } = await db
    .from("render_queue")
    .insert({ asset_id: assetId, status: "pending" })
    .select("id")
    .single();

  if (error) return err(error.message, 500);
  return json<QueueRenderReply>({ ok: true, job_id: data.id });
}

// ── Route: claim-render ─────────────────────────────────────────────

// Jobs whose last attempt died with the agent, at the attempt cap, are never
// reclaimed by claim_render_jobs (it only claims attempts < max). Without this
// sweep they stay 'claimed' forever. Fail them so they surface as failed renders.
// A sweep problem must not stop claiming, so every error is logged and swallowed.
async function failExhaustedRenderJobs(db: ReturnType<typeof serviceClient>, now: string) {
  try {
    const { data, error } = await db
      .from("render_queue")
      .select("id, asset_id, attempts")
      .eq("status", "claimed")
      .lt("lease_expires_at", now)
      .gte("attempts", MAX_RENDER_ATTEMPTS)
      .order("created_at")
      .limit(200);
    if (error) {
      console.error(`[claim-render] exhausted-job listing failed: ${error.message}`);
      return;
    }
    for (const job of data ?? []) {
      const message = `lease expired after ${job.attempts} attempts (agent stopped mid-render)`;
      const { count, error: writeErr } = await db
        .from("render_queue")
        .update({ status: "failed", completed_at: now, error_message: message, lease_expires_at: null }, { count: "exact" })
        .eq("id", job.id)
        .eq("status", "claimed")
        .lt("lease_expires_at", now);
      if (writeErr) {
        console.error(`[claim-render] exhausted job ${job.id}: ${writeErr.message}`);
        continue;
      }
      if (!count) continue; // completed or reclaimed meanwhile
      // A file with a small picture but no large one would otherwise be picked again every scan.
      for (const missing of ["thumbnail_url", "hires_url"]) {
        const { error: assetErr } = await db
          .from("assets")
          .update({ thumbnail_error: "no_preview_or_render_failed" })
          .eq("id", job.asset_id)
          .is(missing, null);
        if (assetErr) console.error(`[claim-render] asset ${job.asset_id}: ${assetErr.message}`);
      }
    }
  } catch (e) {
    console.error(`[claim-render] exhausted-job sweep threw: ${(e as Error).message}`);
  }
}

export async function handleClaimRender(body: Record<string, unknown>, agentId: string) {
  const batchSize = Math.min(optionalCount(body, "batch_size") || 1, MAX_CLAIM_BATCH);
  const db = serviceClient();

  await failExhaustedRenderJobs(db, new Date().toISOString());

  // Use raw SQL via rpc for FOR UPDATE SKIP LOCKED — not available in PostgREST
  // Select pending jobs OR expired-lease claimed jobs, atomically claim them
  const { data: claimedJobs } = okOrThrow(
    await db.rpc("claim_render_jobs", {
      p_agent_id: agentId,
      p_batch_size: batchSize,
      p_lease_minutes: LEASE_DURATION_MINUTES,
      p_max_attempts: MAX_RENDER_ATTEMPTS,
    }),
    "the render claim",
  );

  if (!claimedJobs || claimedJobs.length === 0) {
    return json<ClaimRenderReply>({ ok: true, job: null, jobs: [] });
  }

  // Fetch asset details for all claimed jobs. A failure leaves them claimed until the
  // lease expires; answering without a path makes the agent report the render as failed.
  const assetIds = claimedJobs.map((j) => j.asset_id);
  const assets = rowOrThrow(
    await db
      .from("assets")
      .select("id, relative_path, file_type, filename, file_size, modified_at")
      .in("id", assetIds),
    "the claimed files",
  );

  const assetMap = new Map((assets || []).map((a) => [a.id, a]));

  const jobResults = claimedJobs.map((j): RenderJob => {
    const asset = assetMap.get(j.asset_id);
    return {
      job_id: j.id,
      asset_id: j.asset_id,
      relative_path: asset?.relative_path || null,
      file_type: asset?.file_type || null,
      filename: asset?.filename || null,
      file_size: asset?.file_size ?? null,
      modified_at: asset?.modified_at ?? null,
      attempts: j.attempts,
      lease_expires_at: j.lease_expires_at,
    };
  });

  // Backward compat: single job in `job` field
  return json<ClaimRenderReply>({
    ok: true,
    job: jobResults[0] || null,
    jobs: jobResults,
  });
}

// ── Style group cover after a render ────────────────────────────────

async function refreshGroupCover(db: ReturnType<typeof serviceClient>, assetId: string): Promise<void> {
  const asset = rowOrThrow(
    await db.from("assets").select("style_group_id").eq("id", assetId).maybeSingle(),
    "the file's group",
  );
  if (!asset?.style_group_id) return;

  // The database picks: a cover a person chose, otherwise the automatic order (#2293).
  okOrThrow(await db.rpc("refresh_style_group_primaries", { p_group_ids: [asset.style_group_id] }), "the group's cover");
}

export async function handleCompleteRender(body: Record<string, unknown>) {
  const jobId = requireString(body, "job_id");
  const success = body.success === true;
  const thumbnailUrl = optionalString(body, "thumbnail_url");
  const errorMsg = optionalString(body, "error");

  if (quotesFailedCompletion(success, errorMsg)) return json<CompleteRenderReply>({ ok: true, noop: true, reason: "will be claimed again" });

  const db = serviceClient();

  // The agents treat 404 as final, so only a job that does not exist may answer it.
  const job = rowOrThrow(
    await db
      .from("render_queue")
      .select("asset_id, attempts, claimed_at")
      .eq("id", jobId)
      .maybeSingle(),
    "the render job",
  );

  if (!job) return err("Job not found", 404);

  const hiresUrl = optionalString(body, "hires_url");
  let superseded = false;
  const completion = await persistDamRenderCompletion({
    completeInFlight: (fields) =>
      db.from("render_queue")
        .update(fields, { count: "exact" }).eq("id", jobId)
        .in("status", ["claimed", "processing"]),
    readJob: async () => {
      const { data, error } = await db.from("render_queue")
        .select("status, error_message").eq("id", jobId).single();
      if (error) throw new Error(error.message);
      return data;
    },
    saveThumbnail: async () => {
      // An ingest may land between the read and the write; then decide again on the new row.
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: asset, error } = await db.from("assets")
          .select("thumbnail_url, hires_url, width, created_at, modified_at, last_seen_at")
          .eq("id", job.asset_id).maybeSingle();
        if (error || !asset) return { error, count: 0 };
        // The file was edited after this render was claimed, so this may be the old content.
        superseded = !asset.hires_url && !asset.width && Date.parse(asset.last_seen_at) > Date.parse(job.claimed_at ?? "");
        const saved = await db.from("assets")
          .update({
            thumbnail_error: null,
            ...(superseded ? { thumbnail_url: asset.thumbnail_url ?? thumbnailUrl } : {
              thumbnail_url: versionedPictureUrl(thumbnailUrl!, asset),
              hires_url: hiresUrl ? versionedPictureUrl(hiresUrl, asset) : null,
              ...knownDimensions(optionalNumber(body, "width") ?? 0, optionalNumber(body, "height") ?? 0),
            }),
          }, { count: "exact" })
          .eq("id", job.asset_id).eq("last_seen_at", asset.last_seen_at);
        if (saved.error || saved.count) return saved;
      }
      return { error: null, count: 0 };
    },
    failOwnCompletion: (reason, completedAt) =>
      db.from("render_queue")
        .update({ status: "failed", error_message: reason }, { count: "exact" })
        .eq("id", jobId).eq("status", "completed").eq("completed_at", completedAt),
  }, { success, thumbnailUrl, errorMsg, now: new Date().toISOString() });
  if (!completion.ok) return err(completion.error, 500);
  if (completion.noop) return json<CompleteRenderReply>({ ok: true, noop: true, reason: "job not in flight" });

  if (superseded) {
    const { error } = await db.from("render_queue").insert({ asset_id: job.asset_id, status: "pending" });
    // 23505: a render is already waiting. Anything else heals on the next scan, which still sees no large picture.
    if (error && error.code !== "23505") console.error(`[complete-render] requeue for ${job.asset_id}: ${error.message}`);
  }

  if (success && thumbnailUrl) {
    // Re-evaluate style group primary now that this asset has a working thumbnail
    // The render itself is saved, so a failure here must not report it as failed.
    try {
      await refreshGroupCover(db, job.asset_id);
    } catch (e) {
      console.error(`[complete-render] group cover for ${job.asset_id}:`, (e as Error).message);
    }
  } else if (!success) {
    // Each scan re-queues an unchanged file whose thumbnail failed as a NEW job
    // (attempts restart at 1), so also count the asset's failed jobs. Failed
    // rows are pruned after 3 days, so the limit must fit scans up to a day
    // apart. Ingest of new content and the admin retry clear the history.
    let exhausted = job.attempts >= MAX_RENDER_ATTEMPTS;
    if (!exhausted) {
      const { count, error: countErr } = await db.from("render_queue")
        .select("id", { count: "exact", head: true })
        .eq("asset_id", job.asset_id).eq("status", "failed");
      if (countErr) console.error(`[complete-render] failure count for ${job.asset_id}: ${countErr.message}`);
      exhausted = (count ?? 0) >= FAILED_RENDER_JOBS_BEFORE_GIVING_UP;
    }
    if (exhausted) {
      // Exhausted all attempts — mark asset with permanent thumbnail failure only when a picture is still missing.
      for (const missing of ["thumbnail_url", "hires_url"]) {
        const { error: giveUpErr } = await db
          .from("assets")
          .update({ thumbnail_error: "no_preview_or_render_failed" })
          .eq("id", job.asset_id)
          .is(missing, null);
        if (giveUpErr) console.error(`[complete-render] giving up on ${job.asset_id} was not saved:`, giveUpErr.code);
      }
    }
  }

  return json<CompleteRenderReply>({ ok: true });
}
