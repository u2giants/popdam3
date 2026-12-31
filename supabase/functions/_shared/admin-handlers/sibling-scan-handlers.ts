/**
 * Extracted admin-api handlers for sibling image scanning and ingestion.
 */

import { cancel, enqueue, find, newest, openOf } from "../agent-requests.ts";
import { refreshStyleGroupCounts } from "../style-group-counts-refresh.ts";
import { err, json } from "../http.ts";
import { type Database, typedServiceClient as serviceClient } from "../typed-client.ts";
import { hasParentSegment, isAllowedThumbnailUrl, requireString } from "../validators.ts";

type ScanRequest = NonNullable<Awaited<ReturnType<typeof find>>>;

const KIND = "SIBLING_SCAN";
const EXTENSIONS = [".jpg", ".jpeg", ".png", ".pdf"];
const MAX_OPEN_PER_USER = 3;
/** A scan this young answers the same question again without the file server. */
const REUSE_MS = 10 * 60 * 1000;
/** An older result may no longer be what is in the folder. */
const KEEP_MS = 24 * 60 * 60 * 1000;

const isWithin = (request: ScanRequest, ms: number) => !!request.finished_at && Date.now() - Date.parse(request.finished_at) < ms;

/** A request in the form the screen reads. */
function answerOf(request: ScanRequest) {
  const failed = request.status === "failed" || request.status === "cancelled";
  return {
    status: !request.finished_at ? "pending" : failed ? "failed" : "completed",
    request_id: request.id,
    images: request.result?.images ?? [],
    error_message: failed ? request.error ?? "Scan failed" : null,
    processed_at: request.finished_at,
  };
}

// ── list-sibling-images ─────────────────────────────────────────────

function normalizeFolder(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

export async function handleListSiblingImages(body: Record<string, unknown>, userId: string) {
  if (!userId) return err("Authentication required", 401);
  const folderPath = normalizeFolder(requireString(body, "folder_path"));
  const styleGroupId = typeof body.style_group_id === "string" ? body.style_group_id.trim() : "";
  if (!styleGroupId) return err("style_group_id is required");
  if (!folderPath || hasParentSegment(folderPath)) return err("folder_path must be a path under the NAS root");
  const db = serviceClient();
  const { data: group, error: groupError } = await db.from("style_groups")
    .select("folder_path").eq("id", styleGroupId).maybeSingle();
  if (groupError) return err(groupError.message, 500);
  if (!group) return err("Style group not found", 404);
  if (normalizeFolder(group.folder_path ?? "") !== folderPath) return err("This folder is not this style group's folder");

  return queueSiblingScan(db, folderPath, styleGroupId, userId);
}

// Sentinel cleanup also queues scans for folders derived from stored assets,
// including assets that have no style group.
export async function queueSiblingScan(
  db: ReturnType<typeof serviceClient>,
  folder: string,
  styleGroupId: string | null,
  userId?: string,
) {
  const folderPath = normalizeFolder(folder);
  if (!folderPath || hasParentSegment(folderPath)) return err("folder_path must be a path under the NAS root");
  const last = await newest(db, KIND, { folder_path: folderPath });
  // Internal cleanup needs a replacement for a failed scan before it can hide the file.
  if (last && (!last.finished_at || (isWithin(last, REUSE_MS) && (userId || last.status === "done")))) {
    return json({ ok: true, ...answerOf(last) });
  }

  const { id } = await enqueue(db, KIND, {
    folder_path: folderPath,
    style_group_id: styleGroupId,
    requested_by: userId ?? null,
    extensions: EXTENSIONS,
  });
  // Counted after it is saved, so requests sent at the same moment count each other.
  if (userId && (await openOf(db, KIND, userId)).indexOf(id) >= MAX_OPEN_PER_USER) {
    await cancel(db, id, "Too many scans waiting.");
    return err("You already have scans waiting; try again in a few minutes", 429);
  }
  return json({ ok: true, status: "pending", request_id: id, images: [] });
}

// ── get-sibling-scan-result ─────────────────────────────────────────

export async function handleGetSiblingScanResult(body: Record<string, unknown>) {
  const request = await find(serviceClient(), KIND, requireString(body, "request_id"));
  if (!request) return err("Request not found", 404);
  return json({ ok: true, ...answerOf(request) });
}

// ── get-sibling-scan-by-folder ──────────────────────────────────────

export async function handleGetSiblingScanByFolder(body: Record<string, unknown>) {
  const request = await newest(serviceClient(), KIND, { folder_path: normalizeFolder(requireString(body, "folder_path")) });
  if (!request || (request.finished_at && !isWithin(request, KEEP_MS))) return json({ ok: true, found: false });
  return json({ ok: true, found: true, ...answerOf(request) });
}

// ── ingest-sibling-images ───────────────────────────────────────────

export async function handleIngestSiblingImages(body: Record<string, unknown>, userId: string) {
  const styleGroupId = requireString(body, "style_group_id");
  const images = body.images;
  if (!Array.isArray(images) || images.length === 0) {
    return err("images must be a non-empty array");
  }
  if (images.length > 50) {
    return err("Maximum 50 images per ingestion request");
  }

  const db = serviceClient();

  // Verify style group exists
  const { data: sg, error: sgErr } = await db
    .from("style_groups")
    .select("id, sku, folder_path")
    .eq("id", styleGroupId)
    .maybeSingle();
  if (sgErr) return err(sgErr.message, 500);
  if (!sg) return err("Style group not found", 404);

  const folderPath = normalizeFolder(sg.folder_path ?? "");
  if (!folderPath || hasParentSegment(folderPath)) return err("Scan this folder first");
  const scan = await newest(db, KIND, { folder_path: folderPath }, "done");
  const scannedImages = scan && isWithin(scan, KEEP_MS) ? scan.result?.images : undefined;
  if (!Array.isArray(scannedImages)) return err("Scan this folder first");
  const scanned = new Map<string, Record<string, unknown>>();
  for (const file of scannedImages) {
    if (typeof file?.relative_path === "string" && file.relative_path.startsWith(folderPath + "/")) {
      scanned.set(file.relative_path, file);
    }
  }

  const results: Array<{ filename: string; action: string; asset_id?: string; error?: string }> = [];
  const now = new Date().toISOString();

  for (const img of images) {
    const relativePath = typeof img?.relative_path === "string" ? img.relative_path : "";
    const imgObj = scanned.get(relativePath);
    if (!imgObj) {
      results.push({ filename: relativePath, action: "error", error: "Not found in this group's folder scan; scan again" });
      continue;
    }
    const filename = typeof imgObj.filename === "string" ? imgObj.filename : "";
    const fileSize = typeof imgObj.file_size === "number" ? imgObj.file_size : 0;
    const thumbnailUrl = typeof imgObj.thumbnail_url === "string" ? imgObj.thumbnail_url : null;

    if (!relativePath || !filename) {
      results.push({ filename: filename || "unknown", action: "error", error: "Missing relative_path or filename" });
      continue;
    }
    if (hasParentSegment(relativePath.replace(/\\/g, "/"))) {
      results.push({ filename, action: "error", error: "relative_path may not contain parent segments" });
      continue;
    }
    if (thumbnailUrl && !isAllowedThumbnailUrl(thumbnailUrl)) {
      results.push({ filename, action: "error", error: "thumbnail_url is not an allowed thumbnail host" });
      continue;
    }

    // Check if asset already exists at this path
    const { data: existing, error: existingErr } = await db
      .from("assets")
      .select("id")
      .eq("relative_path", relativePath)
      .maybeSingle();

    if (existingErr) {
      results.push({ filename, action: "error", error: existingErr.message });
      continue;
    }

    if (existing) {
      const { error: linkErr } = await db.from("assets").update({ style_group_id: styleGroupId }).eq("id", existing.id);
      if (linkErr) {
        results.push({ filename, action: "error", error: linkErr.message });
        continue;
      }
      results.push({ filename, action: "linked", asset_id: existing.id });
      continue;
    }

    // Determine file_type from extension
    const ext = filename.split(".").pop()?.toLowerCase() ?? "";
    const extMap: Record<string, Database["public"]["Enums"]["file_type"]> = { psd: "psd", ai: "ai", jpg: "jpg", jpeg: "jpg", png: "png", pdf: "pdf" };
    const fileType = extMap[ext] ?? "jpg";

    const { data: inserted, error: insertErr } = await db
      .from("assets")
      .insert({
        relative_path: relativePath,
        filename,
        file_type: fileType,
        file_size: fileSize,
        modified_at: now,
        quick_hash: `sibling_${relativePath}`,
        quick_hash_version: 0,
        thumbnail_url: thumbnailUrl,
        style_group_id: styleGroupId,
        sku: sg.sku,
        last_seen_at: now,
        ingested_at: now,
      })
      .select("id")
      .single();

    if (insertErr) {
      results.push({ filename, action: "error", error: insertErr.message });
    } else {
      results.push({ filename, action: "created", asset_id: inserted.id });
    }
  }

  // Refresh style group counts
  const groupIds = [styleGroupId];
  try {
    const r = await refreshStyleGroupCounts(db, groupIds);
    if (!r.ok) throw new Error(r.error);
  } catch (e) {
    console.warn("Failed to refresh style group stats:", e);
  }

  const created = results.filter((r) => r.action === "created").length;
  const linked = results.filter((r) => r.action === "linked").length;
  const errors = results.filter((r) => r.action === "error").length;

  return json({ ok: true, results, summary: { created, linked, errors } });
}
