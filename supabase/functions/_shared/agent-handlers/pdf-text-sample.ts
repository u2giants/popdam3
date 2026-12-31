/**
 * The PDF text sample an administrator asks for.
 */
import { current, finish, heldBy, progress } from "../agent-requests.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { optionalNumber, optionalString } from "../validators.ts";
import { sampleValues } from "./pdf-pages.ts";

const PDF_TEXT_SAMPLE_PROGRESS_LIMIT = 25;

export async function handleCompletePdfTextSample(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const results = (body.results as Record<string, unknown>[]) || [];

  if (results.length === 0) return json({ ok: true });

  const rows = results.map((r) => ({
    asset_id: (r.asset_id as string) || null,
    filename: r.filename as string,
    relative_path: r.relative_path as string,
    extraction_method: r.extraction_method as string,
    extracted_text: (r.extracted_text as string) || null,
    page_count: (r.page_count as number) || null,
    char_count: (r.char_count as number) || 0,
    extraction_error: (r.extraction_error as string) || null,
    thumbnail_url: (r.thumbnail_url as string) || null,
    ocr_engine: (r.ocr_engine as string) || null,
  }));

  // An agent reports every file it was asked for. Any other results are late, from a request
  // that was reset or taken over, and must not replace newer text or end the current request.
  const request = await heldBy(db, { id: agentId }, "PDF_TEXT_SAMPLE");
  const asked = request ? sampleValues(request, "id") : new Set<string>();
  if (!request || new Set(rows.map((row) => row.asset_id)).size !== asked.size || !rows.every((row) => row.asset_id !== null && asked.has(row.asset_id))) {
    return json({ ok: true, ignored: true, reason: "not_the_held_request" });
  }

  // Use the bulk RPC which bypasses the per-row trigger, then calls
  // parse_pdf_files_used once per asset — avoids statement-timeout on 25 rows.
  const { error } = await db.rpc("bulk_insert_pdf_text_samples", { p_rows: rows });
  if (error) {
    console.error("[complete-pdf-text-sample] Bulk insert error:", error);
    return err(`Insert failed: ${error.message}`, 500);
  }

  await finish(db, request, { id: agentId }, { result: { count: rows.length } });

  console.log(`[complete-pdf-text-sample] Stored ${rows.length} results`);
  return json({ ok: true });
}

export async function handlePdfTextSampleProgress(
  body: Record<string, unknown>,
  agentId: string,
) {
  const db = serviceClient();

  const processed = Math.max(0, optionalNumber(body, "processed") ?? 0);
  const total = Math.max(0, optionalNumber(body, "total") ?? 0);
  const currentFile = optionalString(body, "current_file") ?? null;
  const currentStep = optionalString(body, "current_step") ?? null;
  const errorMsg = optionalString(body, "error") ?? null;
  const fileResults = Array.isArray(body.file_results) ? (body.file_results as unknown[]).slice(-PDF_TEXT_SAMPLE_PROGRESS_LIMIT) : [];

  const request = await heldBy(db, { id: agentId }, "PDF_TEXT_SAMPLE");
  if (!request) {
    const last = await current(db, "PDF_TEXT_SAMPLE");
    return json({ ok: true, ignored: true, reason: last?.status === "done" ? "already_completed" : "no_active_request" });
  }

  const asked = sampleValues(request, "filename");
  const own = (fileResults as Array<{ filename: string }>).every((file) => asked.has(file.filename));
  // The agent is alive and busy, so it keeps its request even while it works on an earlier one.
  await progress(
    db,
    request,
    { id: agentId },
    own
      ? { processed, total, current_file: currentFile, current_step: currentStep, file_results: fileResults, updated_at: new Date().toISOString() }
      : undefined,
  );
  if (own && errorMsg) await finish(db, request, { id: agentId }, { error: errorMsg.slice(0, 500) });

  return json({ ok: true });
}
