/**
 * The compatibility audit: finds previews made from Illustrator files without PDF content.
 */
import type { ClearCompatThumbnailsReply, GetCompatAuditBatchReply, MaybeIgnoredReply } from "../agent-contract.ts";
import { finish, heldBy, progress } from "../agent-requests.ts";
import { mergeCompatAuditFlagged } from "../compat-audit-preview-merge.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { objectList, optionalCount, optionalString, stringList } from "../validators.ts";

// ── Route: get-compat-audit-batch ────────────────────────────────────
// Returns a paginated batch of AI assets that have a thumbnail_url set.
// The bridge-agent reads source files for each to check /CompatibilityAlert.

const COMPAT_AUDIT_BATCH_SIZE = 200;

export async function handleGetCompatAuditBatch(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  // The full audit gives no other sign of life than asking for its next files.
  for (const kind of ["COMPAT_AUDIT", "COMPAT_AUDIT_PREVIEW"]) {
    const request = await heldBy(db, { id: agentId }, kind);
    if (request) await progress(db, request, { id: agentId });
  }
  // Prefer keyset cursor (after_id) — O(1) with PK index, no timeout at large offsets.
  // Legacy offset still accepted for backward compat with older agent versions.
  const afterId = optionalString(body, "after_id");
  const legacyOffset = optionalCount(body, "offset") ?? 0;

  let query = db
    .from("assets")
    .select("id, relative_path, thumbnail_url")
    .eq("file_type", "ai")
    .eq("is_deleted", false)
    .not("thumbnail_url", "is", null)
    .order("id");

  if (afterId) {
    query = query.gt("id", afterId).limit(COMPAT_AUDIT_BATCH_SIZE);
  } else if (legacyOffset > 0) {
    query = query.range(legacyOffset, legacyOffset + COMPAT_AUDIT_BATCH_SIZE - 1);
  } else {
    query = query.limit(COMPAT_AUDIT_BATCH_SIZE);
  }

  const { data, error } = await query;

  if (error) return err(error.message, 500);

  // The query leaves out files without a picture.
  const assets = (data ?? []) as GetCompatAuditBatchReply["assets"];
  return json<GetCompatAuditBatchReply>({ ok: true, assets, batch_size: COMPAT_AUDIT_BATCH_SIZE });
}

// ── Route: clear-compat-thumbnails ─────────────────────────────────
// Force-clears thumbnail_url and sets thumbnail_error = "no_pdf_compat" for
// assets identified as CompatibilityAlert placeholders.
// Bypasses the normal ingest protection that keeps existing thumbnails.

export async function handleClearCompatThumbnails(body: Record<string, unknown>) {
  const db = serviceClient();
  const assetIds = stringList(body, "asset_ids");

  const CHUNK = 200;
  let cleared = 0;
  for (let i = 0; i < assetIds.length; i += CHUNK) {
    const chunk = assetIds.slice(i, i + CHUNK);
    const { error } = await db
      .from("assets")
      .update({ thumbnail_url: null, thumbnail_error: "no_pdf_compat" })
      .in("id", chunk);
    if (error) return err(error.message, 500);
    cleared += chunk.length;
  }

  return json<ClearCompatThumbnailsReply>({ ok: true, cleared });
}

// ── Route: update-compat-audit-preview ───────────────────────────────
// Called by the Windows agent after each batch during a preview scan.
// The body's `flagged` holds only the assets flagged since the previous write;
// they are appended to the stored list (merged by asset id, so repeats are harmless).

async function savePreviewProgress(db: ReturnType<typeof serviceClient>, body: Record<string, unknown>, agentId: string) {
  const request = await heldBy(db, { id: agentId }, "COMPAT_AUDIT_PREVIEW");
  if (!request) return null;
  const figures = {
    scanned: optionalCount(body, "scanned") ?? 0,
    // No limit: after failed reports, and from old agents, this is everything found so far.
    flagged: mergeCompatAuditFlagged(request.progress?.flagged, objectList(body, "flagged", Infinity)),
  };
  await progress(db, request, { id: agentId }, figures);
  return { request, figures };
}

export async function handleUpdateCompatAuditPreview(body: Record<string, unknown>, agentId: string) {
  const saved = await savePreviewProgress(serviceClient(), body, agentId);
  return json<MaybeIgnoredReply>(saved ? { ok: true } : { ok: true, ignored: true });
}

// ── Route: complete-compat-audit-preview ─────────────────────────────
// Called when the full preview scan finishes. Appends any flagged assets not yet
// delivered, so the admin UI can display the complete list before the user commits
// to the destructive full audit. A failed scan keeps what it found in its progress.

export async function handleCompleteCompatAuditPreview(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const saved = await savePreviewProgress(db, body, agentId);
  if (!saved) return json<MaybeIgnoredReply>({ ok: true, ignored: true });
  const error = optionalString(body, "error");
  await finish(db, saved.request, { id: agentId }, error ? { error: error.slice(0, 500) } : { result: saved.figures });
  return json<MaybeIgnoredReply>({ ok: true });
}

// ── Route: complete-compat-audit ─────────────────────────────────────
// Called when the audit loop finishes.

export async function handleCompleteCompatAudit(body: Record<string, unknown>, agentId: string) {
  const db = serviceClient();
  const request = await heldBy(db, { id: agentId }, "COMPAT_AUDIT");
  if (!request) return json<MaybeIgnoredReply>({ ok: true, ignored: true });
  const figures = { scanned: optionalCount(body, "scanned") ?? 0, cleared: optionalCount(body, "cleared") ?? 0 };
  const error = optionalString(body, "error");
  // What a failed audit already cleared stays visible in its progress.
  if (error) await progress(db, request, { id: agentId }, figures);
  await finish(db, request, { id: agentId }, error ? { error: error.slice(0, 500) } : { result: figures });
  return json<MaybeIgnoredReply>({ ok: true });
}
