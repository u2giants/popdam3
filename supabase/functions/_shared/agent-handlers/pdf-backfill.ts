/**
 * Reads the text of product PDFs in batches, and re-reads old ones.
 */
import type { ClaimPdfBackfillBatchReply, CompletePdfBackfillBatchReply, OkReply, PdfTextResult } from "../agent-contract.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { isPdfBackfillComplete, isPdfRescanMode, isPdfRescanQuietHour } from "../pdf-backfill-state.ts";
import { parsePdfSheetFields } from "../pdf-sheet-fields.ts";
import { serviceClient } from "../service-client.ts";
import type { Json } from "../typed-client.ts";
import { objectList, optionalCount, optionalString } from "../validators.ts";
import { checkedPdfText, isStyleGuideSourcePdfName, savePdfClaim } from "./pdf-pages.ts";
import { readRequest } from "./stored-config.ts";

/** Mirror of the PL/pgSQL parse_pdf_files_used — runs in TS to avoid statement timeouts. */
function parseFilesUsedFromText(text: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  let inSection = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const headerMatch = trimmed.match(/^(files?\s+used|source\s+files?|art\s+files?|design\s+files?)\s*:(.*)/i);
    if (headerMatch) {
      inSection = true;
      const inline = headerMatch[2].trim();
      if (inline) {
        for (const e of inline.split(",")) {
          const entry = e.trim();
          if (entry && entry.length >= 2 && !/^\d+$/.test(entry)) found.push(entry);
        }
        inSection = false;
      }
      continue;
    }
    if (inSection) {
      if (!trimmed || /^\S[^:]*:\s*$/.test(trimmed)) {
        inSection = false;
        continue;
      }
      if (/^\d+$/.test(trimmed) || trimmed.length < 2) continue;
      found.push(trimmed);
    }
  }
  return [...new Set(found)];
}

export async function handleClaimPdfBackfillBatch(agentId: string, agentType: string) {
  if (agentType !== "windows-render" && agentType !== "bridge") return err("PDF backfill requires a render or bridge agent", 403);
  const db = serviceClient();

  const bf = await readRequest(db, "PDF_BACKFILL") ?? {};
  const total = Number(bf.total ?? 0);

  if (bf.status !== "running") {
    return json<ClaimPdfBackfillBatchReply>({ ok: true, assets: [], remaining: 0, total, status: String(bf.status ?? "idle") });
  }

  if (isPdfRescanMode(bf)) {
    // Throttle: the nightly grouping job runs at 1:00 AM New York time. The agent's
    // loop exits on a non-running status and the next heartbeat tries again.
    if (isPdfRescanQuietHour(new Date())) {
      return json<ClaimPdfBackfillBatchReply>({ ok: true, assets: [], remaining: 0, total, status: "quiet_hours", mode: "indra_rescan" });
    }
    const processed = Number(bf.processed ?? 0);
    const stopAfter = Number(bf.stop_after ?? 0);
    if (stopAfter > 0 && processed >= stopAfter) {
      return json<ClaimPdfBackfillBatchReply>({ ok: true, assets: [], remaining: 0, total, status: "stop_after_reached", mode: "indra_rescan" });
    }
    const limit = stopAfter > 0 ? Math.min(10, stopAfter - processed) : 10;
    const { data: claimed, error: rescanErr } = await db.rpc("claim_pdf_rescan_batch", { p_limit: limit });
    if (rescanErr) return err(`claim_pdf_rescan_batch failed: ${rescanErr.message}`, 500);
    const { data: left, error: leftErr } = await db.rpc("count_pdf_rescan_remaining");
    if (leftErr) return err(`count_pdf_rescan_remaining failed: ${leftErr.message}`, 500);
    return json<ClaimPdfBackfillBatchReply>({
      ok: true,
      assets: claimed ?? [],
      remaining: (left as number) ?? 0,
      total,
      status: "running",
      mode: "indra_rescan",
    });
  }

  if (bf.claimed_by_agent_id !== agentId && Number(bf.claim_expires_at_ms) > Date.now()) {
    return err("PDF batch already claimed", 409);
  }

  // Fetch next batch of PDFs not yet in pdf_text_samples.
  // Surface RPC errors as 5xx so the agent retries (and logs a real reason) instead of
  // receiving an ok:true response with empty/garbage data — the latter previously crashed
  // the agent's claim loop with an opaque "error: unknown".
  // Completion now uses bulk_insert_pdf_text_samples(), which suppresses the
  // expensive per-row FILES USED parser. Keep the remaining search-document
  // refreshes well below the former 25-row ceiling while avoiding three-row
  // round-trip overhead across the full backlog.
  const { data: assets, error: claimErr } = await db.rpc("claim_pdf_backfill_batch", { p_limit: 10 });
  if (claimErr) return err(`claim_pdf_backfill_batch failed: ${claimErr.message}`, 500);
  const rows = (assets as Array<{ id: string; filename: string; relative_path: string; needs_thumbnail: boolean }>) || [];

  const { data: countRow, error: countErr } = await db.rpc("count_pdf_backfill_remaining");
  if (countErr) return err(`count_pdf_backfill_remaining failed: ${countErr.message}`, 500);
  if (countRow == null) return err("The number of PDFs left could not be counted.", 500);
  const remaining = countRow as number;

  // The last batch may have committed before its completion count failed.
  if (!rows.length && remaining === 0) {
    const refusal = await savePdfClaim(db, bf, {
      ...bf,
      status: "completed",
      completed_at: new Date().toISOString(),
      remaining,
      live_current_file: null,
      live_current_step: "completed",
    });
    if (refusal) return refusal;
    return json<ClaimPdfBackfillBatchReply>({ ok: true, assets: [], remaining, total, status: "completed" });
  }

  if (rows.length) {
    // The RPC only selects rows. Preserve attempts for unread files returned again on retry.
    const previous = bf.claimed_files as Record<string, string[]> | undefined;
    const refusal = await savePdfClaim(db, bf, {
      ...bf,
      claimed_by_agent_id: agentId,
      claim_expires_at_ms: Date.now() + 15 * 60_000,
      claimed_files: Object.fromEntries(rows.map(({ id }) => [id, previous?.[id] ?? []])),
    });
    if (refusal) return refusal;
  }

  return json<ClaimPdfBackfillBatchReply>({
    ok: true,
    assets: rows,
    remaining,
    total,
    status: "running",
  });
}

// ── Route: complete-pdf-backfill-batch ───────────────────────────────────────

type PdfFileResult = Required<PdfTextResult> & { sample_thumbnail_url: string | null; asset_thumbnail_url: string | null };

export async function handleCompletePdfBackfillBatch(body: Record<string, unknown>) {
  const db = serviceClient();
  // One bad result refuses the message, before anything is saved.
  const results = objectList(body, "results").map((r): PdfFileResult => ({
    ...checkedPdfText(r),
    sample_thumbnail_url: optionalString(r, "sample_thumbnail_url"),
    asset_thumbnail_url: optionalString(r, "asset_thumbnail_url"),
  }));
  if (results.length === 0) return json<CompletePdfBackfillBatchReply>({ ok: true, remaining: 0 });

  if (body.mode === "indra_rescan") {
    if (!isPdfRescanMode(await readRequest(db, "PDF_BACKFILL"))) return err("PDF rescan is not the active mode", 409);
    return completePdfRescanBatch(db, results);
  }

  let filesUsedAdded = 0;

  // 1. Insert into pdf_text_samples (skip assets already there)
  const sampleRows = results.map(({ sample_thumbnail_url, asset_thumbnail_url: _, ...text }) => ({
    ...text,
    thumbnail_url: sample_thumbnail_url,
    sampled_at: new Date().toISOString(),
  }));
  // Use the same bounded bulk path as the PDF sampler. A direct REST upsert
  // fires the expensive per-row FILES USED parser and can exceed the normal
  // statement timeout even for the deliberately small three-file claim.
  const { data: insertedCount, error: sampleErr } = await db.rpc("bulk_insert_pdf_text_samples", {
    p_rows: sampleRows,
  });
  if (sampleErr) return err(`pdf_text_samples upsert failed: ${sampleErr.message}`, 500);
  const committedCount = Number(insertedCount ?? 0);
  if (committedCount !== sampleRows.length) {
    return err(`PDF backfill committed ${committedCount} of ${sampleRows.length} claimed samples`, 409);
  }

  // 2. Parse FILES USED sections and insert to sku_files_used.
  //    Only licensing-sheet / tech-pack PDFs are a valid source (see migration
  //    20260610070731). The DB trigger enforces this too; we filter here so the
  //    files_used_added counter and the direct insert stay consistent with it.
  const resultsWithText = results.filter(
    (r) => r.extracted_text && r.asset_id && isStyleGuideSourcePdfName(r.filename),
  );
  if (resultsWithText.length > 0) {
    const skuRows = rowOrThrow(
      await db.from("assets")
        .select("id, sku")
        .in("id", resultsWithText.map((r) => r.asset_id as string))
        .not("sku", "is", null)
        .neq("sku", ""),
      "the item numbers",
    );

    const skuMap = new Map((skuRows || []).map((r) => [r.id, r.sku]));

    const filesUsedRows: { sku: string; file_name: string; source: string }[] = [];
    for (const r of resultsWithText) {
      const sku = skuMap.get(r.asset_id as string);
      if (!sku) continue;
      const fileNames = parseFilesUsedFromText(r.extracted_text ?? "");
      for (const fn of fileNames) {
        filesUsedRows.push({ sku, file_name: fn, source: "pdf_text" });
      }
    }

    if (filesUsedRows.length > 0) {
      // ignoreDuplicates → returned rows are only the newly-inserted ones, so .select()
      // gives an accurate count of files-used actually added (for the UI summary).
      const { data: inserted } = okOrThrow(
        await db.from("sku_files_used")
          .upsert(filesUsedRows, { onConflict: "sku,file_name", ignoreDuplicates: true })
          .select("sku"),
        "the files used",
      );
      filesUsedAdded = (inserted as unknown[] | null)?.length ?? 0;
    }
  }

  // 3. Update assets.thumbnail_url where currently NULL
  const thumbnailUpdates = results.filter((r) => r.asset_thumbnail_url && r.asset_id);
  const thumbResults = await Promise.all(thumbnailUpdates.map((r) =>
    db.from("assets")
      .update({ thumbnail_url: r.asset_thumbnail_url, thumbnail_error: null })
      .eq("id", r.asset_id as string)
      .is("thumbnail_url", null)
  ));
  const thumbErr = thumbResults.find((res) => res.error)?.error;
  if (thumbErr) return err(`assets thumbnail update failed: ${thumbErr.message}`, 500);

  // 4. Increment processed count in admin_config — atomically in the database
  // (shared-db#4064), so concurrent agents no longer lose counts (u2giants/popdam3#218).
  const nowIso = new Date().toISOString();

  // Count remaining after the inserts above, then use that as the authoritative
  // completion signal. The initial total can become stale if files are sampled
  // outside this job while it is running.
  // An unreadable count must not read as zero, which would end the run as completed.
  const left = rowOrThrow(await db.rpc("count_pdf_backfill_remaining"), "the number of PDFs left");
  if (left == null) return err("The number of PDFs left could not be counted.", 500);
  const remaining = left as number;

  // Per-method outcome tallies (deltas for this batch) for the UI summary.
  const statsDelta: Record<string, number> = {};
  for (const r of results) {
    statsDelta[r.extraction_method] = (statsDelta[r.extraction_method] ?? 0) + 1;
  }

  const bfSet: Record<string, unknown> = { last_batch_at: nowIso, remaining };
  if (isPdfBackfillComplete(remaining)) {
    bfSet.status = "completed";
    bfSet.completed_at = nowIso;
    bfSet.live_current_file = null;
    bfSet.live_current_step = "completed";
  }

  const { error: bfCfgErr } = await db.rpc("admin_config_apply_counters", {
    p_key: "PDF_BACKFILL",
    p_increments: { processed: committedCount, files_used_added: filesUsedAdded, stats: statsDelta },
    p_set: bfSet as Json,
  });
  if (bfCfgErr) return err(`PDF_BACKFILL progress update failed: ${bfCfgErr.message}`, 500);

  console.log(`[complete-pdf-backfill-batch] committed ${results.length} results, remaining=${remaining}`);
  return json<CompletePdfBackfillBatchReply>({ ok: true, remaining });
}

// Backup, the keep-good-text guard and the designer/files-used writes are one
// transaction in commit_pdf_rescan_batch.
async function completePdfRescanBatch(db: ReturnType<typeof serviceClient>, results: PdfFileResult[]) {
  const rows = results.map((r) => ({
    asset_id: r.asset_id,
    filename: r.filename,
    relative_path: r.relative_path,
    extracted_text: r.extracted_text,
    page_count: r.page_count,
    thumbnail_url: r.sample_thumbnail_url,
    error: r.extraction_error,
    fields: r.extracted_text ? parsePdfSheetFields(r.extracted_text, r.filename) : null,
  }));
  const { data: committed, error: commitErr } = await db.rpc("commit_pdf_rescan_batch", { p_rows: rows as Json });
  if (commitErr) return err(`commit_pdf_rescan_batch failed: ${commitErr.message}`, 500);
  const stats = (committed ?? {}) as Record<string, number>;

  const thumbs = results.filter((r) => r.asset_thumbnail_url && r.asset_id);
  const thumbResults = await Promise.all(thumbs.map((r) =>
    db.from("assets")
      .update({ thumbnail_url: r.asset_thumbnail_url, thumbnail_error: null })
      .eq("id", r.asset_id as string)
      .is("thumbnail_url", null)
  ));
  const thumbErr = thumbResults.find((res) => res.error)?.error;
  if (thumbErr) return err(`assets thumbnail update failed: ${thumbErr.message}`, 500);

  // An unreadable count must not read as zero, which would end the run as completed.
  const { data: left, error: leftErr } = await db.rpc("count_pdf_rescan_remaining");
  if (leftErr || left == null) return err(`count_pdf_rescan_remaining failed: ${leftErr?.message ?? "no result"}`, 500);
  const remaining = left as number;
  const nowIso = new Date().toISOString();
  const bfSet: Record<string, unknown> = { last_batch_at: nowIso, remaining };
  if (isPdfBackfillComplete(remaining)) {
    bfSet.status = "completed";
    bfSet.completed_at = nowIso;
    bfSet.live_current_file = null;
    bfSet.live_current_step = "completed";
  }
  const { error: cfgErr } = await db.rpc("admin_config_apply_counters", {
    p_key: "PDF_BACKFILL",
    p_increments: { processed: rows.length, files_used_added: stats.files_used_added ?? 0, stats },
    p_set: bfSet as Json,
  });
  if (cfgErr) return err(`PDF_BACKFILL progress update failed: ${cfgErr.message}`, 500);
  return json<CompletePdfBackfillBatchReply>({ ok: true, remaining });
}

// ── Route: pdf-backfill-progress ─────────────────────────────────────────────

export async function handlePdfBackfillProgress(body: Record<string, unknown>) {
  const db = serviceClient();
  const processed = optionalCount(body, "processed") ?? 0;
  const total = optionalCount(body, "total") ?? 0;
  const currentFile = optionalString(body, "current_file");
  const currentStep = optionalString(body, "current_step");

  // Set-only atomic merge: a whole-object write here would clobber counters that
  // concurrent batch completions just incremented (u2giants/popdam3#218).
  okOrThrow(
    await db.rpc("admin_config_apply_counters", {
      p_key: "PDF_BACKFILL",
      p_increments: {},
      p_set: {
        live_processed: processed,
        live_total: total,
        live_current_file: currentFile,
        live_current_step: currentStep,
        live_remaining: Math.max(0, total - processed),
        live_updated_at: new Date().toISOString(),
      },
    }),
    "PDF_BACKFILL",
  );

  return json<OkReply>({ ok: true });
}
