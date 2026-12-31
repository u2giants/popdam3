/**
 * Starts, pauses and reports the PDF text runs of PopDAM and PopSG.
 */
import { rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { readConfig, saveConfig } from "./stored-config.ts";
import { createHash } from "node:crypto";

// ── Routes: pdf-backfill ─────────────────────────────────────────────────────

export async function handleTriggerPdfBackfill() {
  const db = serviceClient();

  // Accurate remaining count over licensing-sheet / tech-pack PDFs (matches claim_pdf_backfill_batch).
  // count_pdf_backfill_remaining() is the same NOT-EXISTS predicate the agent claims against,
  // so the progress bar total stays consistent with the work actually done.
  // An unreadable count must not read as zero, which would record the run as completed.
  const left = rowOrThrow(await db.rpc("count_pdf_backfill_remaining"), "the number of PDFs left");
  if (left == null) return err("The number of PDFs left could not be counted.", 500);
  const remaining = left as number;
  const nowIso = new Date().toISOString();
  const initialStatus = remaining > 0 ? "running" : "completed";

  await saveConfig(db, "PDF_BACKFILL", {
    status: initialStatus,
    started_at: nowIso,
    completed_at: remaining > 0 ? null : nowIso,
    total: remaining,
    processed: 0,
    remaining,
    last_batch_at: null,
    claimed_by_agent_id: null,
    claimed_by_agent_name: null,
    // Outcome tallies accumulated by complete-pdf-backfill-batch (reset on each run).
    stats: {},
    files_used_added: 0,
  });

  return json({ ok: true, total: remaining });
}

export async function handlePausePdfBackfill() {
  const db = serviceClient();
  const backfill = await readConfig(db, "PDF_BACKFILL");
  await saveConfig(db, "PDF_BACKFILL", { ...backfill, status: "paused" });
  return json({ ok: true });
}

export async function handleResumePdfBackfill() {
  const db = serviceClient();
  const backfill = await readConfig(db, "PDF_BACKFILL");
  await saveConfig(db, "PDF_BACKFILL", { ...backfill, status: "running", resumed_at: new Date().toISOString() });
  return json({ ok: true });
}

export async function handleGetPdfBackfillStatus() {
  const db = serviceClient();
  const mode = (await readConfig(db, "PDF_BACKFILL"))?.mode;
  const countRpc = mode === "indra_rescan" ? "count_pdf_rescan_remaining" : "count_pdf_backfill_remaining";
  const [rowResult, agentsResult, remainingResult] = await Promise.all([
    db.from("admin_config")
      .select("value, updated_at").eq("key", "PDF_BACKFILL").maybeSingle(),
    // Health of the agent that runs the backfill (windows-render after the offload).
    db.from("agent_registrations")
      .select("agent_name, agent_type, last_heartbeat")
      .eq("agent_type", "windows-render")
      .order("last_heartbeat", { ascending: false }),
    db.rpc(countRpc),
  ]);
  const row = rowOrThrow(rowResult, "PDF_BACKFILL");
  const agents = rowOrThrow(agentsResult, "the Windows agents");
  // The screen leaves out a number that is not known.
  if (remainingResult.error) console.error(`${countRpc} failed:`, remainingResult.error.code);

  const OFFLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 min
  const now = Date.now();
  const top = (agents ?? [])[0];
  const lastHb = top?.last_heartbeat ? new Date(top.last_heartbeat).getTime() : 0;
  const agent = top
    ? {
      agent_name: top.agent_name,
      agent_type: top.agent_type,
      last_heartbeat: top.last_heartbeat,
      seconds_ago: lastHb > 0 ? Math.round((now - lastHb) / 1000) : null,
      online: lastHb > 0 && (now - lastHb) < OFFLINE_THRESHOLD_MS,
    }
    : null;

  let backfill = (row?.value as Record<string, unknown> | null) ?? null;
  const remaining = remainingResult.error ? null : (remainingResult.data as number) ?? null;

  // If an agent drained the queue but exited before the final status write (or the original
  // total was stale), normalize it here so the UI shows a terminal result instead of a
  // forever-running/no-details state.
  if (backfill?.status === "running" && remaining === 0) {
    const nowIso = new Date().toISOString();
    backfill = {
      ...backfill,
      status: "completed",
      completed_at: backfill.completed_at ?? nowIso,
      remaining: 0,
      live_current_file: null,
      live_current_step: "completed",
    };
    await saveConfig(db, "PDF_BACKFILL", backfill);
  } else if (backfill && remaining != null && backfill.remaining !== remaining) {
    backfill = { ...backfill, remaining };
  }

  return json({ backfill, agent, remaining_count: remaining, updated_at: row?.updated_at ?? null });
}

async function getPopSgPdfCoverage(db: ReturnType<typeof serviceClient>) {
  const statuses = { pending: 0, claimed: 0, extracted: 0, failed: 0, skipped: 0 };
  let active_pdfs = 0;
  let skipped_too_large = 0;
  const pageSize = 1000;
  while (true) {
    const result = await db.from("style_guide_files")
      .select("relative_path, size_bytes::text, modified_at::text, style_guide_pdf_text(content_identity, status, terminal_reason)")
      .eq("is_active", true).in("file_extension", ["pdf", ".pdf"])
      .order("id").range(active_pdfs, active_pdfs + pageSize - 1);
    const files = rowOrThrow(result, "style guide PDFs") ?? [];
    active_pdfs += files.length;
    for (const file of files) {
      const relation = file.style_guide_pdf_text;
      const text = Array.isArray(relation) ? relation[0] : relation;
      if (!text) continue;
      // Match claim_style_guide_pdf_text, including PostgreSQL's timestamp spelling.
      const identity = createHash("md5")
        .update([file.relative_path, file.size_bytes, file.modified_at].join("|")).digest("hex");
      if (text.content_identity !== identity) continue; // Replacement is waiting.
      statuses[text.status as keyof typeof statuses]++;
      if (text.status === "skipped" && text.terminal_reason?.startsWith("File exceeds")) skipped_too_large++;
    }
    if (files.length < pageSize) break;
  }
  return { active_pdfs, skipped_too_large, statuses };
}

export async function handleTriggerPopSgPdfBackfill() {
  const db = serviceClient();
  const dam = await readConfig(db, "PDF_BACKFILL");
  if (dam?.status === "running") return err("Finish or pause the PopDAM PDF backfill first", 409);

  const coverage = await getPopSgPdfCoverage(db);
  const now = new Date().toISOString();
  await saveConfig(db, "POPSG_PDF_BACKFILL", {
    status: "running",
    started_at: now,
    completed_at: null,
    processed: 0,
    refused: 0,
    total: coverage.active_pdfs,
    initial_statuses: coverage.statuses,
  });
  return json({ ok: true, coverage });
}

export async function handlePausePopSgPdfBackfill() {
  const db = serviceClient();
  const backfill = await readConfig(db, "POPSG_PDF_BACKFILL");
  await saveConfig(db, "POPSG_PDF_BACKFILL", { ...backfill, status: "paused" });
  return json({ ok: true });
}

export async function handleGetPopSgPdfBackfillStatus() {
  const db = serviceClient();
  const [result, coverage] = await Promise.all([
    db.from("admin_config").select("value,updated_at").eq("key", "POPSG_PDF_BACKFILL").maybeSingle(),
    getPopSgPdfCoverage(db),
  ]);
  const row = rowOrThrow(result, "POPSG_PDF_BACKFILL");
  return json({ ok: true, backfill: row?.value ?? null, coverage, updated_at: row?.updated_at ?? null });
}
