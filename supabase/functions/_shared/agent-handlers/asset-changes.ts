/**
 * Changes to files PopDAM already knows: the changed-file check, edits, and files that are gone.
 */
import type { AssetIdReply, CheckChangedReply, CheckChangedRequest, ListLiveAssetPathsReply, RetireStaleAssetReply } from "../agent-contract.ts";
import { groupAssetLookupPaths } from "../asset-lookup-groups.ts";
import { rowOrThrow } from "../db-result.ts";
import { createHiresBackfillSelector } from "../hires-backfill.ts";
import { err, json } from "../http.ts";
import { getCachedConfig } from "../metadata-derivation.ts";
import { admitOldSheets, isBeforeScanCutoff } from "../old-sheets.ts";
import { serviceClient } from "../service-client.ts";
import { writeWithRetry } from "../sg-render-completion.ts";
import {
  AI_INHERITANCE_COLUMNS,
  inheritedAiFields,
  RETIRED_STALE_MARKER,
  type RetirementIdentity,
  revivalSeenAt,
  staleRetirementRefusal,
} from "../stale-asset-retirement.ts";
import { IDENTITY_COLUMNS } from "../surviving-copy.ts";
import type { Database } from "../typed-client.ts";
import { objectList, optionalString, requireCount, requireExactString, requireString } from "../validators.ts";

type Tables = Database["public"]["Tables"];
type AssetUpdate = Tables["assets"]["Update"];

const CHECK_CHANGED_MAX_BATCH = 500;

// ── Route: retire-stale-asset ───────────────────────────────────────
//
// The agent calls this only after confirming on disk that the stale path is
// gone and the survivor's file exists (#81). This never moves a record, so the
// #51 move guard is unaffected. Copies come first: a failure leaves it live.

/** The identity columns by name; the copied AI fields are read by key. */
type RetiringAssetRow = Pick<RetirementIdentity, keyof RetirementIdentity>;

export async function handleRetireStaleAsset(body: Record<string, unknown>) {
  const staleId = requireString(body, "asset_id");
  const survivorId = requireString(body, "surviving_asset_id");
  const absentPath = requireString(body, "confirmed_absent_path");
  const db = serviceClient();

  const columns = [IDENTITY_COLUMNS, ...AI_INHERITANCE_COLUMNS].join(", ");
  const { data: rows, error: readError } = await db.from("assets").select<string, RetiringAssetRow>(columns).in("id", [staleId, survivorId]);
  if (readError) return err(readError.message, 500);
  const stale = rows?.find((r) => r.id === staleId);
  const survivor = rows?.find((r) => r.id === survivorId);
  if (!stale || !survivor) return json<RetireStaleAssetReply>({ ok: true, retired: false, reason: "not_found" });

  const refusal = staleRetirementRefusal(stale, survivor, absentPath);
  if (refusal) return json<RetireStaleAssetReply>({ ok: true, retired: false, reason: refusal });

  const { count: openCheckouts, error: checkoutError } = await db
    .from("asset_checkouts")
    .select("id", { count: "exact", head: true })
    .eq("asset_id", staleId)
    .is("checked_in_at", null);
  if (checkoutError) return err(checkoutError.message, 500);
  if (openCheckouts) return json<RetireStaleAssetReply>({ ok: true, retired: false, reason: "open_checkout" });

  const inherited = inheritedAiFields(stale, survivor);
  if (Object.keys(inherited).length > 0) {
    const { error } = await db.from("assets").update(inherited).eq("id", survivorId);
    if (error) return err(error.message, 500);
  }

  const { count: survivorTags, error: tagCountError } = await db
    .from("asset_tags")
    .select("id", { count: "exact", head: true })
    .eq("asset_id", survivorId);
  if (tagCountError) return err(tagCountError.message, 500);
  if (!survivorTags) {
    const { data: tags, error } = await db
      .from("asset_tags")
      .select("tag, source, category, status, confidence, model, evidence")
      .eq("asset_id", staleId)
      .eq("status", "active");
    if (error) return err(error.message, 500);
    if (tags?.length) {
      const { error: insertError } = await db.from("asset_tags").insert(
        tags.map((t) => ({ ...t, asset_id: survivorId })),
      );
      if (insertError) return err(insertError.message, 500);
    }
  }

  const { count: survivorCharCount, error: survivorCharError } = await db
    .from("asset_characters")
    .select("asset_id", { count: "exact", head: true })
    .eq("asset_id", survivorId);
  if (survivorCharError) return err(survivorCharError.message, 500);
  if (!survivorCharCount) {
    const { data: links, error: linkError } = await db.from("asset_characters").select("*").eq("asset_id", staleId);
    if (linkError) return err(linkError.message, 500);
    if (links?.length) {
      const { error: insertError } = await db.from("asset_characters").insert(
        links.map((l) => ({ ...l, asset_id: survivorId })),
      );
      if (insertError) return err(insertError.message, 500);
    }
  }

  const { error: historyError } = await db.from("asset_path_history").insert({
    asset_id: staleId,
    old_relative_path: stale.relative_path,
    new_relative_path: `${RETIRED_STALE_MARKER}${survivorId}`,
  });
  if (historyError) return err(historyError.message, 500);

  const { error: retireError } = await db.from("assets").update({ is_deleted: true }).eq("id", staleId).eq("is_deleted", false);
  if (retireError) return err(retireError.message, 500);
  return json<RetireStaleAssetReply>({ ok: true, retired: true });
}

// ── Route: list-live-asset-paths ────────────────────────────────────
//
// End-of-scan reconciliation (#1117): the bridge pages through every live
// record and checks the ones its disk walk did not see.

const LIVE_PATH_PAGE_SIZE = 1000;

export async function handleListLiveAssetPaths(body: Record<string, unknown>) {
  const afterId = optionalString(body, "after_id");
  const db = serviceClient();
  let query = db
    .from("assets")
    .select("id, relative_path, file_missing_at")
    .eq("is_deleted", false)
    .order("id", { ascending: true })
    .limit(LIVE_PATH_PAGE_SIZE);
  if (afterId) query = query.gt("id", afterId);
  const { data, error } = await query;
  if (error) return err(error.message, 500);
  const rows = data ?? [];
  return json<ListLiveAssetPathsReply>({
    ok: true,
    assets: rows,
    next_after_id: rows.length === LIVE_PATH_PAGE_SIZE ? rows[rows.length - 1].id : null,
  });
}

// ── Route: update-asset ─────────────────────────────────────────────

const ALLOWED_UPDATE_FIELDS = [
  "thumbnail_url",
  "thumbnail_error",
  "status",
  "tags",
  "width",
  "height",
  "artboards",
  "file_size",
  "ai_description",
  "scene_description",
  "workflow_status",
  "is_licensed",
  "licensor_id",
  "property_id",
  "asset_type",
  "art_source",
  "big_theme",
  "little_theme",
  "design_ref",
  "design_style",
  "pdf_page2_url",
] as const satisfies ReadonlyArray<keyof AssetUpdate>;

export async function handleUpdateAsset(body: Record<string, unknown>) {
  const assetId = requireString(body, "asset_id");
  const updates: Partial<Record<typeof ALLOWED_UPDATE_FIELDS[number], unknown>> = {};

  for (const field of ALLOWED_UPDATE_FIELDS) {
    if (body[field] !== undefined) {
      updates[field] = body[field];
    }
  }

  optionalString(body, "pdf_page2_url");
  if (Object.keys(updates).length === 0) {
    return err("No valid fields to update");
  }

  const db = serviceClient();
  const saved = await writeWithRetry(() =>
    db
      .from("assets")
      .update(updates as AssetUpdate)
      .eq("id", assetId)
  );

  if (!saved.ok) return err(saved.error.message, 500);
  return json<AssetIdReply>({ ok: true, asset_id: assetId });
}

// ── Main router ─────────────────────────────────────────────────────

// ── Route: check-changed ─────────────────────────────────────────────

export async function handleCheckChanged(body: Record<string, unknown>) {
  const files = objectList(body, "files", CHECK_CHANGED_MAX_BATCH).map((f): CheckChangedRequest["files"][number] => ({
    relative_path: requireExactString(f, "relative_path"),
    modified_at: requireString(f, "modified_at"),
    file_size: requireCount(f, "file_size"),
    hires_backfill_eligible: f.hires_backfill_eligible !== false,
  }));
  if (files.length === 0) return err("files must be a non-empty array");

  const db = serviceClient();
  const relativePaths = files.map((f) => f.relative_path);

  // Fetch existing assets by relative_path. The IN list travels in the request
  // URL, so long NAS paths overflow the gateway limit (400/414) when hundreds
  // are sent at once; that error made the bridge treat every file as changed.
  // Paths too large for one request miss existingMap and are reprocessed individually.
  const lookupGroups = groupAssetLookupPaths(relativePaths);

  const existingAssets: Array<Record<string, any>> = [];
  const LOOKUP_CONCURRENCY = 6;
  for (let gi = 0; gi < lookupGroups.length; gi += LOOKUP_CONCURRENCY) {
    const results = await Promise.all(
      lookupGroups.slice(gi, gi + LOOKUP_CONCURRENCY).map((paths) =>
        db
          .from("assets")
          .select(
            "id, is_deleted, last_seen_at, relative_path, filename, created_at, modified_at, file_size, quick_hash, content_sha256, thumbnail_url, thumbnail_error, hires_url, width, height",
          )
          .in("relative_path", paths)
      ),
    );
    for (const { data, error } of results) {
      if (error) return err(error.message || "asset lookup failed", 500);
      existingAssets.push(...(data || []));
    }
  }

  // Build lookup map
  const existingMap = new Map<string, {
    id: string;
    is_deleted: boolean;
    last_seen_at: string;
    created_at: string;
    modified_at: string;
    filename: string | null;
    file_size: number | null;
    quick_hash: string | null;
    content_sha256: string | null;
    thumbnail_url: string | null;
    thumbnail_error: string | null;
    hires_url: string | null;
    width: number | null;
    height: number | null;
  }>();
  for (const asset of existingAssets) {
    existingMap.set(asset.relative_path, {
      id: asset.id,
      is_deleted: asset.is_deleted === true,
      last_seen_at: (asset.last_seen_at as string | null) ?? "",
      created_at: asset.created_at,
      modified_at: asset.modified_at,
      filename: asset.filename,
      file_size: asset.file_size,
      quick_hash: asset.quick_hash,
      content_sha256: asset.content_sha256,
      thumbnail_url: asset.thumbnail_url,
      thumbnail_error: asset.thumbnail_error,
      hires_url: asset.hires_url,
      width: asset.width,
      height: asset.height,
    });
  }

  // Determine which files are new or changed
  const changed: string[] = [];
  // Files that are unchanged but have retryable thumbnail failures
  const needsThumbnail: string[] = [];
  // Existing unchanged rows seed the bridge agent's per-scan content identity
  // set, so duplicate copies later in traversal can bypass hash move detection.
  const existingContentIdentities: CheckChangedReply["existing_content_identities"] = [];
  // Changed-on-disk files that already have a thumbnail: when the content hash
  // turns out equal the bridge reuses the stored name instead of orphaning it.
  const existingThumbnails: CheckChangedReply["existing_thumbnails"] = [];
  const PERMANENT_THUMB_ERRORS = ["no_preview_or_render_failed"];
  // Hi-res backfill (popdam3#1272): re-render a few unchanged assets per batch
  // that predate the hi-res rendition. Only thumbnails that hit the 800px cap
  // (or whose size was never recorded) can have a larger source.
  const selectBackfill = createHiresBackfillSelector();
  // Unchanged hidden records need their latest history entry to tell whether a
  // returning file revives them (#2405). Everything else stays untouched.
  const unchangedHidden: Array<{ path: string; id: string; last_seen_at: string; quick_hash: string | null; thumbnail_url: string | null }> = [];

  for (const f of files) {
    const rp = f.relative_path;
    const existing = existingMap.get(rp);

    if (!existing) {
      changed.push(rp);
      continue;
    }

    const incomingMod = new Date(f.modified_at).getTime();
    const existingMod = new Date(existing.modified_at).getTime();
    const incomingSize = f.file_size;

    // A ≤1ms mtime delta is stat-precision noise, not a save. Node's number and
    // bigint stats round fractional milliseconds differently — bridge 1.16.34
    // (2026-11-20) sent the bigint variant and re-ingested the whole catalog
    // against stored values from the number variant. A real save moves mtime
    // by seconds, and no editor preserves size while shifting 1ms.
    const modDrift = Math.abs(incomingMod - existingMod);
    if (Number.isNaN(modDrift) || modDrift > 1 || incomingSize !== (existing.file_size ?? 0)) {
      changed.push(rp);
      if (existing.quick_hash && existing.thumbnail_url) {
        existingThumbnails.push({ relative_path: rp, quick_hash: existing.quick_hash, thumbnail_url: existing.thumbnail_url });
      }
      continue;
    }

    if (existing.is_deleted) {
      unchangedHidden.push({
        path: rp,
        id: existing.id,
        last_seen_at: existing.last_seen_at,
        quick_hash: existing.quick_hash,
        thumbnail_url: existing.thumbnail_url,
      });
      continue;
    }

    if (existing.quick_hash && existing.filename) {
      existingContentIdentities.push({
        relative_path: rp,
        filename: existing.filename,
        quick_hash: existing.quick_hash,
      });
    }

    // Unchanged file with a retryable thumbnail failure (including
    // no_pdf_compat): the bridge reprocesses it, applies its skip rules, and
    // queues the Windows render itself (#1094: the only render scheduling path).
    if (
      !existing.thumbnail_url &&
      existing.thumbnail_error &&
      !PERMANENT_THUMB_ERRORS.includes(existing.thumbnail_error)
    ) {
      needsThumbnail.push(rp);
    } else {
      const thumbnail = selectBackfill(existing, rp, f.hires_backfill_eligible !== false);
      if (!thumbnail) continue;
      needsThumbnail.push(rp);
      // The bridge reads an unchanged file in full only when its record has no full hash (#2197).
      existingThumbnails.push(existing.content_sha256 ? { ...thumbnail, has_content_hash: true } : thumbnail);
    }
  }

  if (unchangedHidden.length > 0) {
    const latestHistoryByAsset = new Map<string, { new_relative_path: string; detected_at: string }>();
    const HISTORY_ID_CHUNK = 100;
    const HISTORY_PAGE_SIZE = 1000;
    const hiddenIds = unchangedHidden.map((h) => h.id);
    for (let i = 0; i < hiddenIds.length; i += HISTORY_ID_CHUNK) {
      const idChunk = hiddenIds.slice(i, i + HISTORY_ID_CHUNK);
      for (let offset = 0;; offset += HISTORY_PAGE_SIZE) {
        const rows = rowOrThrow(
          await db
            .from("asset_path_history")
            .select("asset_id, new_relative_path, detected_at")
            .in("asset_id", idChunk)
            .order("detected_at", { ascending: false })
            .order("id", { ascending: false })
            .range(offset, offset + HISTORY_PAGE_SIZE - 1),
          "the file's retirement history",
        ) as Array<{ asset_id: string; new_relative_path: string; detected_at: string }> | null;
        const page = rows ?? [];
        for (const row of page) {
          const prev = latestHistoryByAsset.get(row.asset_id);
          if (!prev || Date.parse(row.detected_at) > Date.parse(prev.detected_at)) {
            latestHistoryByAsset.set(row.asset_id, {
              new_relative_path: row.new_relative_path,
              detected_at: row.detected_at,
            });
          }
        }
        if (page.length < HISTORY_PAGE_SIZE) break;
      }
    }

    const now = Date.now();
    for (const hidden of unchangedHidden) {
      const lastHistory = latestHistoryByAsset.get(hidden.id) ?? null;
      if (revivalSeenAt(lastHistory, hidden.last_seen_at, now)) {
        changed.push(hidden.path);
        if (hidden.quick_hash && hidden.thumbnail_url) {
          existingThumbnails.push({
            relative_path: hidden.path,
            quick_hash: hidden.quick_hash,
            thumbnail_url: hidden.thumbnail_url,
          });
        }
      }
    }
  }

  // Sheets from before the scan cutoff that the bridge may still process (#2022).
  const scanMinDate = await getCachedConfig<string>(db, "SCAN_MIN_DATE");
  const toProcess = new Set([...changed, ...needsThumbnail]);
  const oldSheets = await admitOldSheets(
    db,
    files
      .filter((f) => toProcess.has(f.relative_path) && isBeforeScanCutoff(f.modified_at, scanMinDate))
      .map((f) => f.relative_path),
  );

  return json<CheckChangedReply>({
    ok: true,
    changed,
    old_sheets: oldSheets,
    needs_thumbnail: needsThumbnail,
    existing_content_identities: existingContentIdentities,
    existing_thumbnails: existingThumbnails,
  });
}
