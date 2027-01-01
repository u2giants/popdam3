/**
 * Clean-up scans: Illustrator files saved without PDF content, and blank previews.
 */
import type { CompleteAiSentinelScanReply, CompleteBlankThumbCleanupReply, LoadAiIgnoreListReply, MarkAiIgnoredRequest, OkReply } from "../agent-contract.ts";
import { finishBatch, heldBy, matchesBatch } from "../agent-requests.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { markAiIgnored } from "../mark-ai-ignored.ts";
import { serviceClient } from "../service-client.ts";
import { objectList, optionalString, optionalText, requireBoolean, requireExactString, requireString } from "../validators.ts";

// ── Route: complete-ai-sentinel-scan ────────────────────────────────

const SENTINEL_TEXT = "This is an Adobe® Illustrator® File that was saved without PDF Content.";

export async function handleCompleteAiSentinelScan(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  // A late report, or one of another agent, changes nothing.
  const scan = await heldBy(db, { id: agentId }, "AI_SENTINEL_SCAN");
  if (!scan) return json<CompleteAiSentinelScanReply>({ ok: true });

  const results = objectList(body, "results").map((r) => ({
    asset_id: requireString(r, "asset_id"),
    filename: requireExactString(r, "filename"),
    relative_path: requireExactString(r, "relative_path"),
    is_sentinel: requireBoolean(r, "is_sentinel"),
  }));

  if (!matchesBatch(scan, results)) return json<CompleteAiSentinelScanReply>({ ok: true });

  const sentinelFiles = results.filter((r) => r.is_sentinel);

  // Upsert sentinel files into pdf_text_samples (unique constraint on asset_id)
  if (sentinelFiles.length > 0) {
    const rows = sentinelFiles.map((r) => ({
      asset_id: r.asset_id,
      filename: r.filename,
      relative_path: r.relative_path,
      extraction_method: "pdf_text",
      extracted_text: SENTINEL_TEXT,
      char_count: SENTINEL_TEXT.length,
      page_count: 1,
      extraction_error: null,
      thumbnail_url: null,
    }));
    okOrThrow(await db.rpc("bulk_insert_pdf_text_samples", { p_rows: rows }), "the files found by the scan");
  }

  // Each request holds one batch and the figures of the batches before it.
  const { total_ai, batch_size, last_id, ...figures } = scan.payload as {
    total_ai: number;
    batch_size: number;
    last_id: string;
    found: number;
    processed: number;
  };
  const newFound = figures.found + sentinelFiles.length;
  const newProcessed = figures.processed + results.length;

  // Read before the batch ends: after a failed read the same batch is offered again.
  const nextBatch = newProcessed >= total_ai || results.length < batch_size ? [] : rowOrThrow(
    await db
      .from("assets")
      .select("id, filename, relative_path")
      .eq("file_type", "ai")
      .eq("is_deleted", false)
      .gt("id", last_id)
      .order("id", { ascending: true })
      .limit(batch_size),
    "the next files to scan",
  ) ?? [];

  await finishBatch(db, "AI_SENTINEL_SCAN", scan, agentId, { found: newFound, processed: newProcessed }, nextBatch);

  return json<CompleteAiSentinelScanReply>({ ok: true, found: newFound, processed: newProcessed });
}

// ── Route: complete-blank-thumb-cleanup ─────────────────────────────────────

const BLANK_THUMB_BATCH_SIZE_AGENT = 25;

export async function handleCompleteBlankThumbCleanup(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  // A late report, or one of another agent, changes nothing.
  const cleanup = await heldBy(db, { id: agentId }, "BLANK_THUMB_CLEANUP");
  if (!cleanup) return json<CompleteBlankThumbCleanupReply>({ ok: true });

  const results = objectList(body, "results").map((r) => ({
    asset_id: requireString(r, "asset_id"),
    file_type: optionalString(r, "file_type"),
    relative_path: requireExactString(r, "relative_path"),
    is_blank: requireBoolean(r, "is_blank"),
  }));

  if (!matchesBatch(cleanup, results)) return json<CompleteBlankThumbCleanupReply>({ ok: true });

  const blankResults = results.filter((r) => r.is_blank);

  // Clear thumbnail_url and set thumbnail_error for blank assets
  if (blankResults.length > 0) {
    const blankIds = blankResults.map((r) => r.asset_id);
    okOrThrow(await db.from("assets").update({ thumbnail_url: null, thumbnail_error: "blank_render" }).in("id", blankIds), "the blank thumbnails");

    // Permanently ignore blank .ai files
    const blankAiFiles = blankResults.filter((r) => r.file_type === "ai");
    if (blankAiFiles.length > 0) {
      const ignoreRows = blankAiFiles.map((r) => ({ relative_path: r.relative_path, reason: "blank_render" }));
      okOrThrow(
        await db.from("scanner_ai_ignores").upsert(ignoreRows, { onConflict: "relative_path", ignoreDuplicates: true }),
        "the files to ignore",
      );
    }
  }

  // Each request holds one batch and the figures of the batches before it.
  const { total, last_id, ...figures } = cleanup.payload as { total: number; last_id: string; processed: number; cleaned: number };
  const counted = { processed: figures.processed + results.length, cleaned: figures.cleaned + blankResults.length };

  // Read before the batch ends: after a failed read the same batch is offered again.
  const nextBatch = counted.processed >= total || results.length < BLANK_THUMB_BATCH_SIZE_AGENT ? [] : rowOrThrow(
    await db
      .from("assets")
      .select("id, thumbnail_url, file_type, relative_path")
      .not("thumbnail_url", "is", null)
      .eq("is_deleted", false)
      .gt("id", last_id)
      .order("id", { ascending: true })
      .limit(BLANK_THUMB_BATCH_SIZE_AGENT),
    "the next thumbnails to check",
  ) ?? [];

  await finishBatch(db, "BLANK_THUMB_CLEANUP", cleanup, agentId, counted, nextBatch);

  return json<CompleteBlankThumbCleanupReply>({ ok: true, ...counted });
}

// ── Routes: load-ai-ignore-list and mark-ai-ignored ─────────────────

export async function handleLoadAiIgnoreList() {
  const db = serviceClient();
  const { data, error } = await db
    .from("scanner_ai_ignores")
    .select("relative_path, reason, snoozed_until")
    .or("snoozed_until.is.null,snoozed_until.gt." + new Date().toISOString());
  if (error) return err(`load-ai-ignore-list failed: ${error.message}`, 500);
  return json<LoadAiIgnoreListReply>({ ok: true, ignores: data ?? [] });
}

const IGNORE_REASONS: MarkAiIgnoredRequest["reason"][] = ["no_pdf_compat", "pdf_sibling", "blank_render"];

export async function handleMarkAiIgnored(body: Record<string, unknown>) {
  const db = serviceClient();
  const relativePath = optionalText(body, "relative_path");
  const sent = optionalString(body, "reason");
  if (!relativePath || !sent) return err("relative_path and reason required", 400);
  const reason = IGNORE_REASONS.find((known) => known === sent);
  if (!reason) return err(`reason must be one of: ${IGNORE_REASONS.join(", ")}`, 400);
  try {
    await markAiIgnored(db, relativePath, reason);
  } catch (e) {
    return err((e as Error).message, 500);
  }
  return json<OkReply>({ ok: true });
}
