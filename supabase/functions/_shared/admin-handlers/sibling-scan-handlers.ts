/**
 * Extracted admin-api handlers for sibling image scanning and ingestion.
 */

import { refreshStyleGroupCounts } from "../style-group-counts-refresh.ts";
import { err, json } from "../http.ts";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { type Database, typedServiceClient as serviceClient } from "../typed-client.ts";
import { hasParentSegment, isAllowedThumbnailUrl, requireString } from "../validators.ts";

const SIBLING_SCAN_CACHE_TTL_MS = 10 * 60 * 1000;

function isRecent(updatedAt: string | null | undefined): boolean {
  if (!updatedAt) return false;
  const updated = Date.parse(updatedAt);
  return Number.isFinite(updated) && Date.now() - updated < SIBLING_SCAN_CACHE_TTL_MS;
}

function isStaleClaim(value: Record<string, unknown>, updatedAt?: string | null): boolean {
  if (value.status !== "claimed") return false;
  const claimedAt = typeof value.claimed_at === "string" ? value.claimed_at : updatedAt;
  return !isRecent(claimedAt);
}

async function markStaleScanFailed(
  db: ReturnType<typeof serviceClient>,
  key: string,
  value: Record<string, unknown>,
) {
  okOrThrow(
    await db.from("admin_config").update({
      value: {
        ...value,
        status: "failed",
        processed_at: new Date().toISOString(),
        images: [],
        error_message: "Bridge Agent did not finish this folder scan within 10 minutes. Please try again.",
      },
      updated_at: new Date().toISOString(),
    }).eq("key", key),
    "the folder scan request",
  );
}

// ── list-sibling-images ─────────────────────────────────────────────

function normalizeFolder(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

async function nextUserRequest(db: ReturnType<typeof serviceClient>, userId: string) {
  const userRequests = () =>
    db.from("admin_config").select("key, requested_at:value->>requested_at")
      .like("key", "sibling_scan_request_%").eq("value->>requested_by", userId);
  // Concurrent callers seeing the same queue head must compete for one insert.
  const { data: latest, error: headError } = await userRequests()
    .order("value->>requested_at", { ascending: false }).limit(1).maybeSingle();
  if (headError) return err(headError.message, 500);
  const { data: waiting, error: quotaError } = await userRequests()
    .in("value->>status", ["pending", "claimed"]).limit(3);
  if (quotaError) return err(quotaError.message, 500);
  if (!waiting || waiting.length >= 3) return err("You already have scans waiting; try again in a few minutes", 429);
  const predecessor = latest?.key ?? `first-${Math.floor(Date.now() / SIBLING_SCAN_CACHE_TTL_MS)}`;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${userId}/${predecessor}`));
  const requestId = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const latestTime = Date.parse(latest?.requested_at ?? "") || 0;
  return { requestId, requestedAt: new Date(Math.max(Date.now(), latestTime + 1)).toISOString() };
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
  // Check for a recent completed result for this folder (within 10 minutes)
  const { data: existingRows, error: lookupError } = await db
    .from("admin_config")
    .select("key, value, updated_at")
    .like("key", "sibling_scan_request_%")
    .eq("value->>folder_path", folderPath)
    .order("updated_at", { ascending: false })
    .limit(50);

  if (lookupError) return err(lookupError.message, 500);
  if (existingRows) {
    for (const row of existingRows) {
      const val = row.value as Record<string, unknown>;
      if (!val || val.folder_path !== folderPath) continue;

      if (isStaleClaim(val, row.updated_at)) {
        console.log(`[list-sibling-images] Expiring stale claimed request for ${folderPath}`);
        await markStaleScanFailed(db, row.key, val);
        continue;
      }

      if (val.status === "completed") {
        if (!isRecent(row.updated_at)) continue;
        console.log(`[list-sibling-images] Returning cached result for ${folderPath}`);
        return json({
          ok: true,
          status: "completed",
          request_id: row.key.replace("sibling_scan_request_", ""),
          images: val.images ?? [],
        });
      }

      if (val.status === "failed") {
        if (!isRecent(row.updated_at)) continue;
        // Internal cleanup needs a replacement scan before it can hide the file.
        if (!userId) break;
        console.log(`[list-sibling-images] Returning cached failure for ${folderPath}`);
        return json({
          ok: true,
          status: "failed",
          request_id: row.key.replace("sibling_scan_request_", ""),
          images: [],
          error_message: val.error_message ?? "Scan failed",
        });
      }

      if (val.status === "pending" || val.status === "claimed") {
        console.log(`[list-sibling-images] Already ${val.status} for ${folderPath}`);
        return json({
          ok: true,
          status: "pending",
          request_id: row.key.replace("sibling_scan_request_", ""),
          images: [],
        });
      }
    }
  }

  const request = userId ? await nextUserRequest(db, userId) : { requestId: crypto.randomUUID(), requestedAt: new Date().toISOString() };
  if (request instanceof Response) return request;
  const { requestId, requestedAt } = request;
  const { error } = await db.from("admin_config").insert({
    key: `sibling_scan_request_${requestId}`,
    value: {
      folder_path: folderPath,
      style_group_id: styleGroupId,
      requested_by: userId,
      requested_at: requestedAt,
      status: "pending",
      extensions: [".jpg", ".jpeg", ".png", ".pdf"],
    },
    updated_at: new Date().toISOString(),
  });

  if (error?.code === "23505") return err("A scan was just queued; try again", 429);
  if (error) return err(error.message, 500);

  return json({
    ok: true,
    status: "pending",
    request_id: requestId,
    images: [],
  });
}

// ── get-sibling-scan-result ─────────────────────────────────────────

export async function handleGetSiblingScanResult(body: Record<string, unknown>) {
  const requestId = requireString(body, "request_id");
  const db = serviceClient();

  const { data, error } = await db
    .from("admin_config")
    .select("key, value, updated_at")
    .eq("key", `sibling_scan_request_${requestId}`)
    .maybeSingle();

  if (error) return err(error.message, 500);
  if (!data) return err("Request not found", 404);

  const val = data.value as Record<string, unknown>;
  if (isStaleClaim(val, data.updated_at)) {
    await markStaleScanFailed(db, data.key, val);
    return json({
      ok: true,
      status: "failed",
      images: [],
      error_message: "Bridge Agent did not finish this folder scan within 10 minutes. Please try again.",
      processed_at: new Date().toISOString(),
    });
  }

  return json({
    ok: true,
    status: val.status ?? "pending",
    images: val.images ?? [],
    error_message: val.error_message ?? null,
    processed_at: val.processed_at ?? null,
  });
}

// ── get-sibling-scan-by-folder ──────────────────────────────────────

export async function handleGetSiblingScanByFolder(body: Record<string, unknown>) {
  const rawPath = requireString(body, "folder_path");
  const folderPath = rawPath.trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  const db = serviceClient();

  const rows = rowOrThrow(
    await db
      .from("admin_config")
      .select("key, value, updated_at")
      .like("key", "sibling_scan_request_%")
      .order("updated_at", { ascending: false })
      .limit(50),
    "the folder scan requests",
  );

  if (rows) {
    for (const row of rows) {
      const val = row.value as Record<string, unknown>;
      if (!val || val.folder_path !== folderPath) continue;

      const requestId = row.key.replace("sibling_scan_request_", "");

      if (isStaleClaim(val, row.updated_at)) {
        await markStaleScanFailed(db, row.key, val);
        return json({
          ok: true,
          found: true,
          status: "failed",
          request_id: requestId,
          images: [],
          error_message: "Bridge Agent did not finish this folder scan within 10 minutes. Please try again.",
          processed_at: new Date().toISOString(),
        });
      }

      if (val.status === "completed") {
        return json({
          ok: true,
          found: true,
          status: "completed",
          request_id: requestId,
          images: val.images ?? [],
          processed_at: val.processed_at ?? null,
        });
      }

      if (val.status === "failed") {
        return json({
          ok: true,
          found: true,
          status: "failed",
          request_id: requestId,
          images: [],
          error_message: val.error_message ?? "Scan failed",
          processed_at: val.processed_at ?? null,
        });
      }

      if (val.status === "pending" || val.status === "claimed") {
        return json({
          ok: true,
          found: true,
          status: "pending",
          request_id: requestId,
          images: [],
        });
      }
    }
  }

  return json({ ok: true, found: false });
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
  const { data: scan, error: scanError } = await db.from("admin_config")
    .select("value").like("key", "sibling_scan_request_%")
    .eq("value->>folder_path", folderPath).eq("value->>status", "completed")
    .order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (scanError) return err(scanError.message, 500);
  const scannedImages = (scan?.value as { images?: unknown } | null | undefined)?.images;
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
