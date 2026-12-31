/**
 * Reads the text of one PDF page with the configured vision model.
 * Used by the PDF backfill, the PDF text sample and the style-guide PDF text.
 */
import type { PdfTextResult, TranscribeReply } from "../agent-contract.ts";
import { heldBy } from "../agent-requests.ts";
import { poolFromCentral } from "../central-pool.ts";
import { err, json } from "../http.ts";
import { modelPoolRefusal } from "../model-pool-core.ts";
import { isActivePdfWork } from "../pdf-backfill-state.ts";
import { pdfVisionModels, pdfVisionModelToRun } from "../pdf-vision-models.ts";
import { openRouterPdfModel, PdfPageRefusedError, transcribePdfPageAlongRoute, validatePopSgPdfPage } from "../popsg-pdf-vision.ts";
import { serviceClient } from "../service-client.ts";
import { centralKeyError, loadCentralPopdamKeys } from "../shared-ai-config.ts";
import type { Json } from "../typed-client.ts";
import { optionalCount, optionalString, optionalText, requireExactString, requireString } from "../validators.ts";

// ── PDF Backfill helpers ──────────────────────────────────────────────────────

/**
 * Style Guide Sources are parsed ONLY from licensing-sheet / tech-pack PDFs.
 * Mirror of the SQL is_style_guide_source_pdf() predicate. The backfill claim is
 * already scoped to these PDFs, but we re-check the filename here as defense in depth.
 */
export function isStyleGuideSourcePdfName(filename: string | null | undefined): boolean {
  if (!filename) return false;
  const f = filename.toLowerCase();
  return (
    f.includes("licensing sheet") || f.includes("licensing_sheet") ||
    f.includes("license sheet") || f.includes("license_sheet") ||
    f.includes("tech pack") || f.includes("tech_pack") ||
    f.includes("techpack")
  );
}

/** Meta transcription of one page of PopDAM PDF work this agent holds. The key never leaves the server. */
export async function handleTranscribePdfPage(body: Record<string, unknown>, agentId: string) {
  const assetId = requireString(body, "asset_id");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(assetId)) return err("Invalid asset_id", 400);
  try {
    validatePopSgPdfPage(body.image_base64);
  } catch (error) {
    return err((error as Error).message, 400);
  }
  const db = serviceClient();
  const [assetRes, sampleRes, configRes, sampleRequest] = await Promise.all([
    db.from("assets").select("filename,is_deleted,file_type").eq("id", assetId).maybeSingle(),
    db.from("pdf_text_samples").select("asset_id").eq("asset_id", assetId).limit(1),
    db.from("admin_config").select("key,value").in("key", ["PDF_BACKFILL"]),
    heldBy(db, { id: agentId }, "PDF_TEXT_SAMPLE"),
  ]);
  if (assetRes.error || sampleRes.error || configRes.error) return err("PDF transcription eligibility could not be verified", 503);
  if (!assetRes.data || assetRes.data.is_deleted || assetRes.data.file_type !== "pdf") return err("PDF transcription requires an active PDF", 409);
  const work = Object.fromEntries((configRes.data ?? []).map((r) => [r.key, r.value as Record<string, unknown>]));
  // Same rule as claim_pdf_backfill_batch: a licensing sheet or tech pack with no stored text yet.
  const needsBackfill = (sampleRes.data ?? []).length === 0 && isStyleGuideSourcePdfName(assetRes.data.filename);
  const sample = sampleRequest !== null && sampleValues(sampleRequest, "id").has(assetId);
  if (!sample && !isActivePdfWork(assetId, agentId, work.PDF_BACKFILL, needsBackfill)) {
    return err("PDF transcription requires PDF work this agent is doing now", 409);
  }
  const result = await transcribeConfiguredPdfPage(db, body, sample ? undefined : work.PDF_BACKFILL);
  return result instanceof Response ? result : json<TranscribeReply>({ ok: true, text: result.text });
}

/** Runs one configured, pooled Meta model on a validated page. 502 = provider or key trouble; anything else is a refusal. */
export async function transcribeConfiguredPdfPage(
  db: ReturnType<typeof serviceClient>,
  body: Record<string, unknown>,
  backfill?: Record<string, unknown>,
): Promise<Response | { text: string }> {
  const central = await loadCentralPopdamKeys(db);
  if (!Array.isArray(central.runtime?.assignments)) return err("PDF transcription settings could not be read", 503);
  const model = pdfVisionModelToRun(pdfVisionModels(central.runtime.assignments), body.model);
  if (!model) return err("PDF transcription requires a model selected in Settings", 403);
  const pool = poolFromCentral(central.runtime.pool, [model, openRouterPdfModel(model)]);
  const poolRefusal = modelPoolRefusal(model, pool);
  if (poolRefusal) return err(`MODEL_NOT_IN_POOL: ${poolRefusal}`, 403);
  const metaKeys = ["meta", "meta-backup"].flatMap((id) => central.keys.get(id) ?? []);
  if (!metaKeys.length) return err(centralKeyError("meta", central.status.meta), 502);
  // Unticking the OpenRouter copy of the model in the Model Pool removes that step.
  const openRouter = modelPoolRefusal(openRouterPdfModel(model), pool) ? undefined : central.keys.get("openrouter");
  if (backfill) {
    // Backfill renders page zero only. Reserve each selected model once, including a distinct fallback.
    const files = backfill.claimed_files as Record<string, string[]>;
    const id = requireString(body, "asset_id");
    if (files[id].includes(model)) return err("PDF transcription already requested", 409);
    const next = { ...backfill, claimed_files: { ...files, [id]: [...files[id], model] } };
    const refusal = await savePdfClaim(db, backfill, next);
    if (refusal) return refusal;
  }
  try {
    return { text: await transcribePdfPageAlongRoute(model, { meta: metaKeys, openRouter }, body.image_base64 as string) };
  } catch (error) {
    return err((error as Error).message, error instanceof PdfPageRefusedError ? 403 : 502);
  }
}

/** What an agent read in one PDF. The name and path are the ones the server gave it, returned unchanged. */
export function checkedPdfText(r: Record<string, unknown>): Required<PdfTextResult> {
  return {
    asset_id: optionalString(r, "asset_id"),
    filename: requireExactString(r, "filename"),
    relative_path: requireExactString(r, "relative_path"),
    extraction_method: requireString(r, "extraction_method"),
    extracted_text: optionalText(r, "extracted_text"),
    ocr_engine: optionalString(r, "ocr_engine"),
    page_count: optionalCount(r, "page_count") || null,
    char_count: optionalCount(r, "char_count") ?? 0,
    extraction_error: optionalString(r, "extraction_error"),
  };
}

// ── Route: claim-pdf-backfill-batch ──────────────────────────────────────────

// Compare the entire snapshot so a pause, concurrent request or progress update cannot be overwritten.
export async function savePdfClaim(db: ReturnType<typeof serviceClient>, previous: Record<string, unknown>, next: Record<string, unknown>) {
  const { data, error } = await db.from("admin_config").update({ value: next as NonNullable<Json>, updated_at: new Date().toISOString() })
    .eq("key", "PDF_BACKFILL").eq("value", JSON.stringify(previous)).select("key");
  if (error) return err("PDF claim could not be saved", 503);
  return data?.length ? null : err("PDF claim changed", 409);
}

// ── Route: complete-pdf-text-sample ─────────────────────────────────

// Agents do not send the id of a sample request. A message about other files belongs to an
// earlier request that was reset while the agent worked on it.
export const sampleValues = (request: { payload: Record<string, unknown> }, key: "id" | "filename") =>
  new Set((request.payload.assets as Array<{ id: string; filename: string }>).map((asset) => asset[key]));
