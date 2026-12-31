/**
 * The PDF text sample an administrator asks for.
 */
import type { CompletePdfTextSampleReply, PdfTextSampleProgressReply } from "../agent-contract.ts";
import { current, finish, heldBy, progress } from "../agent-requests.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { objectList, optionalCount, optionalString } from "../validators.ts";
import { checkedPdfText, sampleValues } from "./pdf-pages.ts";

const PDF_TEXT_SAMPLE_PROGRESS_LIMIT = 25;

export async function handleCompletePdfTextSample(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  // One bad result refuses the message, before anything is saved.
  const rows = objectList(body, "results").map((r) => ({ ...checkedPdfText(r), thumbnail_url: optionalString(r, "thumbnail_url") }));

  if (rows.length === 0) return json<CompletePdfTextSampleReply>({ ok: true });

  // An agent reports every file it was asked for. Any other results are late, from a request
  // that was reset or taken over, and must not replace newer text or end the current request.
  const request = await heldBy(db, { id: agentId }, "PDF_TEXT_SAMPLE");
  const asked = request ? sampleValues(request, "id") : new Set<string>();
  if (!request || new Set(rows.map((row) => row.asset_id)).size !== asked.size || !rows.every((row) => row.asset_id !== null && asked.has(row.asset_id))) {
    return json<CompletePdfTextSampleReply>({ ok: true, ignored: true, reason: "not_the_held_request" });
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
  return json<CompletePdfTextSampleReply>({ ok: true });
}

export async function handlePdfTextSampleProgress(
  body: Record<string, unknown>,
  agentId: string,
) {
  const db = serviceClient();

  const processed = optionalCount(body, "processed") ?? 0;
  const total = optionalCount(body, "total") ?? 0;
  const currentFile = optionalString(body, "current_file");
  const currentStep = optionalString(body, "current_step");
  const errorMsg = optionalString(body, "error");
  const fileResults = objectList(body, "file_results").slice(-PDF_TEXT_SAMPLE_PROGRESS_LIMIT);

  const request = await heldBy(db, { id: agentId }, "PDF_TEXT_SAMPLE");
  if (!request) {
    const last = await current(db, "PDF_TEXT_SAMPLE");
    return json<PdfTextSampleProgressReply>({ ok: true, ignored: true, reason: last?.status === "done" ? "already_completed" : "no_active_request" });
  }

  const asked = sampleValues(request, "filename");
  const own = fileResults.every((file) => asked.has(file.filename as string));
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

  return json<PdfTextSampleProgressReply>({ ok: true });
}
