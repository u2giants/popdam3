/**
 * File intake: an agent reports a new, changed or moved file.
 */
import type { IngestReply } from "../agent-contract.ts";
import { changedFields } from "../changed-fields.js";
import { okOrThrow, rowOrThrow } from "../db-result.ts";
import { type FileIdentity, moveMatchTier } from "../file-identity.ts";
import { contentChanged, knownDimensions, PICTURE_OUT_OF_DATE } from "../hires-backfill.ts";
import { err, json } from "../http.ts";
import { resolveAuthoritativeLicensing } from "../licensing-resolution.ts";
import { deriveMetadataFromPath, getCachedConfig } from "../metadata-derivation.ts";
import { findPagedMoveCandidate } from "../move-candidates.ts";
import { admitOldSheets, isBeforeScanCutoff } from "../old-sheets.ts";
import { isExcludedRelativePath, isJunkFile } from "../path-filters.ts";
import { serviceClient } from "../service-client.ts";
import { parseSku } from "../sku-parser.ts";
import { revivalSeenAt } from "../stale-asset-retirement.ts";
import { keepKnownDivision, STYLE_GROUP_ASSIGNMENT_COLUMNS } from "../style-group-assignment.ts";
import { findArtworkCopies } from "../surviving-copy.ts";
import type { Database } from "../typed-client.ts";
import { optionalNumber, optionalString, requireCanonicalRelativePath, requireExactString, requireString } from "../validators.ts";
import { INDEXED_WRITE_MEASUREMENT, logIndexedWriteResult } from "./indexed-write-log.ts";
import { assignToStyleGroup, buildSkuFields } from "./style-group.ts";

type Tables = Database["public"]["Tables"];
type AssetInsert = Tables["assets"]["Insert"];
type AssetUpdate = Tables["assets"]["Update"];

// ── Route: ingest ───────────────────────────────────────────────────

/**
 * The columns handleIngest reads by name from an asset already at that path. Its
 * select joins the group columns at run time, so the client cannot work them out.
 */
type ExistingAssetRow = {
  id: string;
  is_deleted: boolean | null;
  last_seen_at: string;
  thumbnail_url: string | null;
  quick_hash: string | null;
  quick_hash_version: number | null;
  content_sha256: string | null;
  nas_ino: number | null;
  style_group_id: string | null;
  style_groups: Record<string, unknown> | Record<string, unknown>[] | null;
};

export async function handleIngest(
  body: Record<string, unknown>,
  agentId?: string,
) {
  // Guard: reject ingestion if force_stop is set
  if (agentId) {
    const db = serviceClient();
    const agentReg = rowOrThrow(
      await db
        .from("agent_registrations")
        .select("metadata")
        .eq("id", agentId)
        .maybeSingle(),
      "the agent's status record",
    );

    const meta = (agentReg?.metadata as Record<string, unknown>) || {};
    if (meta.force_stop === true || meta.scan_abort === true) {
      return json(
        {
          ok: false,
          error: "Ingestion blocked: scan is stopped. " +
            "Clear force_stop in admin to resume.",
        },
        403,
      );
    }
  }

  const relativePath = requireCanonicalRelativePath(body, "relative_path");

  // Reject paths that match the centralized exclusion filter
  if (isExcludedRelativePath(relativePath)) {
    return json<IngestReply>({ ok: true, skipped: true, reason: "excluded_path", id: null });
  }
  const filename = requireExactString(body, "filename");

  // ── Junk-file guard: skip system/temp files before any DB work ──
  if (isJunkFile(filename.trim(), relativePath)) {
    return json<IngestReply>({ ok: true, action: "skipped", reason: "junk file" });
  }

  // ── Configurable subfolder filter ──
  // If SCAN_ALLOWED_SUBFOLDERS is set and non-empty, only allow files under those subfolders of "Decor/"
  // If not set or empty, allow all files through (no filter)
  const ingestParts = relativePath.split("/");
  const db0 = serviceClient();
  const subfolderValue = await getCachedConfig<string[]>(db0, "SCAN_ALLOWED_SUBFOLDERS");
  const allowedSubfolders = Array.isArray(subfolderValue) ? subfolderValue : [];
  if (allowedSubfolders.length > 0) {
    const ingestDecorIndex = ingestParts.findIndex(
      (p) => p.toLowerCase() === "decor",
    );
    if (ingestDecorIndex !== -1) {
      const ingestSubFolder = (ingestParts[ingestDecorIndex + 1] || "").toLowerCase();
      if (!allowedSubfolders.includes(ingestSubFolder)) {
        return json<IngestReply>({ ok: true, action: "rejected_subfolder", reason: "ignored folder" });
      }
    }
  }

  // Defense in depth: reject files inside ___OLD folders
  const hasOldFolder = ingestParts.some((p) => p.toLowerCase() === "___old");
  if (hasOldFolder) {
    return json<IngestReply>({ ok: true, action: "noop", reason: "excluded ___old folder" });
  }

  const fileType = requireString(body, "file_type");
  const fileSize = optionalNumber(body, "file_size") ?? 0;
  const modifiedAt = requireString(body, "modified_at");
  const fileCreatedAt = optionalString(body, "file_created_at");
  const quickHash = requireString(body, "quick_hash");
  const quickHashVersion = optionalNumber(body, "quick_hash_version") ?? 1;
  const skipMoveDetection = body.skip_move_detection === true;
  // Foolproof move identity (#1198 item 3): stable volume key + inode at the
  // scanning bridge, full-content hash as the cross-volume fallback. The inode
  // travels as a string (bigint column; JSON numbers lose precision past 2^53).
  const nasVolume = optionalString(body, "nas_volume");
  const nasInoRaw = body.nas_ino;
  const nasIno = (typeof nasInoRaw === "string" || typeof nasInoRaw === "number") && /^\d{1,20}$/.test(String(nasInoRaw)) ? String(nasInoRaw) : null;
  // The API returns the stored number as a number; as text, equal numbers match and nothing is rewritten (#2207).
  // Sent as text so a bigint keeps every digit; the generated type only knows number.
  const nasInoColumn = nasIno as unknown as number;
  const newNasIno = (stored: unknown) => (nasIno && String(stored ?? "") !== nasIno ? { nas_ino: nasInoColumn } : {});
  const contentSha256 = optionalString(body, "content_sha256") || null;
  const thumbnailUrl = optionalString(body, "thumbnail_url");
  // Hi-res AI tagging rendition (popdam3#1272). Replaced with every new
  // thumbnail so a stale hi-res copy never outlives the thumbnail it matched.
  const hiresUrl = optionalString(body, "hires_url") || null;
  const thumbnailError = optionalString(body, "thumbnail_error");
  const width = optionalNumber(body, "width") ?? 0;
  const height = optionalNumber(body, "height") ?? 0;

  const pdfPage2Url = optionalString(body, "pdf_page2_url");

  if (!["psd", "ai", "pdf", "png", "jpg"].includes(fileType)) {
    return err("file_type must be 'psd', 'ai', 'pdf', 'png', or 'jpg'");
  }

  const db = serviceClient();

  // A file from before the scan cutoff enters only as a sheet of a style group
  // that already exists (owner ruling 2026-12-24, #2022).
  const beforeCutoff = isBeforeScanCutoff(modifiedAt, await getCachedConfig<string>(db, "SCAN_MIN_DATE"));
  if (beforeCutoff && (await admitOldSheets(db, [relativePath])).length === 0) {
    return json<IngestReply>({ ok: true, action: "skipped", reason: "before_scan_min_date" });
  }

  const derived = await deriveMetadataFromPath(relativePath, db);

  // SKU parsing from filename
  const parsed = await parseSku(filename, { fileDate: fileCreatedAt || modifiedAt });

  const licensing = await resolveAuthoritativeLicensing(db, derived.is_licensed, parsed);
  // ERP outranks the folder on whether the product is licensed.
  if (licensing.is_licensed != null) derived.is_licensed = licensing.is_licensed;
  const skuFields = buildSkuFields(parsed, licensing);

  // assets<->style_groups has two FKs (assets.style_group_id and
  // style_groups.primary_asset_id), so the embed must name one or PostgREST
  // rejects it (PGRST201). Never treat a failed lookup as "no row": that
  // turned every re-scan into a duplicate-key insert and a 500.
  const { data: existingByPath, error: existingByPathErr } = await db
    .from("assets")
    .select<string, ExistingAssetRow>(
      `*, style_groups!assets_style_group_id_fkey(${STYLE_GROUP_ASSIGNMENT_COLUMNS.join(", ")})`,
    )
    .eq("relative_path", relativePath)
    .maybeSingle();
  if (existingByPathErr) {
    console.error("ingest: existing-by-path lookup failed:", existingByPathErr.code, existingByPathErr.message);
    return err(`Existing asset lookup failed: ${existingByPathErr.message}`, 502);
  }

  // ── 1) Move detection: same file relocated ──
  //
  // Tier order (#1198 item 3, owner ruling 2026-11-19 — a move must be proven,
  // never guessed): the NAS file identity first. (nas_volume, nas_ino) is the
  // same file instance through any rename or folder move on one volume, with a
  // name-or-size sanity guard against inode reuse; content_sha256 covers
  // cross-volume moves (a copy gets a new inode) and keeps the exact disk
  // basename (#1233) so a renamed copy can never steal a record. The
  // (quick_hash, basename) match stays as the last resort for records ingested
  // before the identity columns — it is a SAMPLED hint that collides for
  // template-derived files (docs/archive/quirks-fixed-history.md #51), with its existing guard rails:
  //   - skip move detection for 0-byte files (constant hash);
  //   - require the EXACT disk basename of relative_path (a same-hash file
  //     whose disk name differs by as little as a leading space is a different
  //     file (#1233));
  //   - only act when the candidate is UNIQUE (≥2 rows is ambiguous → don't
  //     ping-pong between them).
  // Bridge agents that see the same (quick_hash, filename) more than once in a
  // scan pass set skip_move_detection for later copies. That is the only place
  // with live filesystem context, and it lets genuine duplicate copies settle
  // into one asset row per path instead of flip-flapping one row forever.
  let existingByHash: ({ id: string; relative_path: string } & Record<string, unknown>) | null = null;
  if (fileSize > 0 && !skipMoveDetection && !existingByPath) {
    const subject: FileIdentity = {
      id: "",
      relative_path: relativePath,
      filename,
      file_size: fileSize,
      quick_hash: quickHash,
      nas_volume: nasVolume,
      nas_ino: nasIno,
      content_sha256: contentSha256,
    };
    const tierCandidates = async (
      filters: Array<["nas_volume" | "nas_ino" | "content_sha256", string]>,
    ): Promise<Array<{ id: string; relative_path: string } & Record<string, unknown>>> => {
      let query = db.from("assets").select("*").eq("is_deleted", false).neq("relative_path", relativePath);
      for (const [column, value] of filters) query = query.eq(column, value);
      const { data, error } = await query.limit(2);
      if (error) throw new Error(error.message);
      return (data ?? []) as Array<{ id: string; relative_path: string } & Record<string, unknown>>;
    };
    // Tier 1 — inode (same file instance; catches renames).
    if (nasVolume && nasIno) {
      const rows = await tierCandidates([["nas_volume", nasVolume], ["nas_ino", nasIno]]);
      if (rows.length === 1 && moveMatchTier(subject, rows[0] as unknown as FileIdentity) === "inode") {
        existingByHash = rows[0];
      }
    }
    // Tier 2 — full content hash (cross-volume move; the disk name kept).
    if (!existingByHash && contentSha256) {
      const rows = await tierCandidates([["content_sha256", contentSha256]]);
      if (rows.length === 1 && moveMatchTier(subject, rows[0] as unknown as FileIdentity) === "content_hash") {
        existingByHash = rows[0];
      }
    }
    // Tier 3 — scan same-hash rows in stable pages until uniqueness is known.
    if (!existingByHash) {
      existingByHash = await findPagedMoveCandidate(relativePath, async (afterId) => {
        let query = db.from("assets").select("*")
          .eq("quick_hash", quickHash)
          .eq("is_deleted", false)
          .neq("relative_path", relativePath)
          .order("id");
        if (afterId) query = query.gt("id", afterId);
        const { data, error } = await query.limit(100);
        if (error) throw new Error(error.message);
        return (data ?? []) as Array<{ id: string; relative_path: string } & Record<string, unknown>>;
      });
    }
  }

  // ColdLion may no longer have an item whose division it gave us earlier.
  keepKnownDivision(skuFields, existingByHash ?? existingByPath);

  if (existingByHash) {
    const oldPath = existingByHash.relative_path;
    const reDerived = await deriveMetadataFromPath(relativePath, db);
    if (licensing.is_licensed != null) reDerived.is_licensed = licensing.is_licensed;

    // Thumbnail logic: protect existing working thumbnails from being overwritten by errors
    const thumbMove: AssetUpdate = {};
    if (thumbnailUrl) {
      thumbMove.thumbnail_url = thumbnailUrl;
      thumbMove.hires_url = hiresUrl;
      thumbMove.thumbnail_error = null;
    } else if (thumbnailError) {
      const current = rowOrThrow(
        await db.from("assets").select("thumbnail_url").eq("id", existingByHash.id).maybeSingle(),
        "the file's thumbnail",
      );
      if (!current?.thumbnail_url) {
        thumbMove.thumbnail_error = thumbnailError;
      }
    }

    const moveUpdates: AssetUpdate = {
      relative_path: relativePath,
      filename,
      modified_at: modifiedAt,
      file_created_at: fileCreatedAt || modifiedAt,
      last_seen_at: new Date().toISOString(),
      // The file is on the NAS again at its new path (badge cleared if set).
      file_missing_at: null,
      // Identity only when provided, so a pre-identity bridge never clears it.
      ...(nasVolume ? { nas_volume: nasVolume } : {}),
      ...newNasIno(existingByHash.nas_ino),
      ...("content_sha256" in body ? { content_sha256: contentSha256 } : {}),
      workflow_status: reDerived.workflow_status,
      is_licensed: reDerived.is_licensed,
      ...thumbMove,
      ...skuFields,
    };
    const { last_seen_at: _moveSeen, ...moveCandidate } = moveUpdates;
    const moveDiff = { ...changedFields(existingByHash, moveCandidate), last_seen_at: moveUpdates.last_seen_at };
    // Before the move: once the new path is saved, a repeat no longer sees a move.
    okOrThrow(
      await db.from("asset_path_history").insert({
        asset_id: existingByHash.id,
        old_relative_path: oldPath,
        new_relative_path: relativePath,
      }),
      "the file's earlier path",
    );
    const moveQuery = db.from("assets").update(moveDiff).eq("id", existingByHash.id);
    const { data: movedRows, error: moveError } = INDEXED_WRITE_MEASUREMENT ? await moveQuery.select("id") : await moveQuery;
    logIndexedWriteResult("public.assets", "ingest-move", 1, moveError ? 0 : INDEXED_WRITE_MEASUREMENT ? movedRows?.length ?? null : null);

    if (moveError) return err(moveError.message, 500);

    await assignToStyleGroup(relativePath, existingByHash.id, skuFields, reDerived, licensing, db, {
      styleGroupId: (existingByHash.style_group_id as string | null) ?? null,
    }, beforeCutoff);

    return json<IngestReply>({
      ok: true,
      action: "moved",
      asset_id: existingByHash.id,
      licensing,
    });
  }

  // ── 2) Update existing by path ──

  if (existingByPath) {
    // Thumbnail update logic:
    // - If incoming has a thumbnailUrl, ALWAYS overwrite (successful generation)
    // - If incoming has only a thumbnailError, only set it if there's no existing working thumbnail
    const thumbnailFields: AssetUpdate = {};
    if (thumbnailUrl) {
      // Always overwrite with a working thumbnail
      thumbnailFields.thumbnail_url = thumbnailUrl;
      thumbnailFields.hires_url = hiresUrl;
      thumbnailFields.thumbnail_error = null;
    } else if (thumbnailError) {
      // Only set error if asset doesn't already have a working thumbnail
      // Fetch current thumbnail_url to check
      const currentAsset = rowOrThrow(
        await db.from("assets").select("thumbnail_url").eq("id", existingByPath.id).maybeSingle(),
        "the file's thumbnail",
      );
      if (!currentAsset?.thumbnail_url) {
        thumbnailFields.thumbnail_error = thumbnailError;
      }
    }
    // Edited content without a new picture: let the render queue accept the file again.
    const pictureOutOfDate = !thumbnailUrl && contentChanged(existingByPath, {
      quick_hash: quickHash,
      quick_hash_version: quickHashVersion,
      content_sha256: contentSha256,
    });
    if (pictureOutOfDate && existingByPath.thumbnail_url) thumbnailFields.thumbnail_error = null;

    // A file back at the path of a record retired as stale, or retired because
    // the file had vanished from the NAS, is live again. Other soft deletes
    // (purges, duplicates) stay deleted.
    let revivedAt: string | null = null;
    if (existingByPath.is_deleted) {
      const { data: lastHistory, error: historyError } = await db
        .from("asset_path_history")
        .select("new_relative_path, detected_at")
        .eq("asset_id", existingByPath.id)
        .order("detected_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (historyError) return err(historyError.message, 500);
      revivedAt = revivalSeenAt(lastHistory, existingByPath.last_seen_at, Date.now());
    }

    const updateFields: AssetUpdate = {
      ...(revivedAt ? { is_deleted: false } : {}),
      filename,
      file_type: fileType as AssetInsert["file_type"],
      file_size: fileSize,
      ...(pictureOutOfDate ? PICTURE_OUT_OF_DATE : knownDimensions(width, height)),
      modified_at: modifiedAt,
      file_created_at: fileCreatedAt || modifiedAt,
      quick_hash: quickHash,
      quick_hash_version: quickHashVersion,
      last_seen_at: revivedAt ?? new Date().toISOString(),
      // The file is on the NAS (seen by the walk; changed enough to ingest),
      // so any "no longer on the NAS" mark is cleared.
      file_missing_at: null,
      // Identity only when provided, so a pre-identity bridge never clears it.
      ...(nasVolume ? { nas_volume: nasVolume } : {}),
      ...newNasIno(existingByPath.nas_ino),
      ...("content_sha256" in body ? { content_sha256: contentSha256 } : {}),
      workflow_status: derived.workflow_status,
      is_licensed: derived.is_licensed,
      ...(pdfPage2Url ? { pdf_page2_url: pdfPage2Url } : {}),
      ...thumbnailFields,
      ...skuFields,
    };
    // Send only real differences; an unchanged re-scan writes nothing, because
    // rewriting identical values (plus last_seen_at alone) bloats public.assets
    // (popcre/shared-db#5747). last_seen_at therefore advances only when the
    // file changed.
    const { last_seen_at: _seen, ...updateCandidate } = updateFields;
    const updateDiff = changedFields(existingByPath as Record<string, unknown>, updateCandidate);
    if (Object.keys(updateDiff).length > 0) {
      let updateQuery = db.from("assets").update({ ...updateDiff, ...(pictureOutOfDate ? PICTURE_OUT_OF_DATE : {}), last_seen_at: updateFields.last_seen_at })
        .eq("id", existingByPath.id);
      if (revivedAt) {
        // A concurrent revival can consume the marker before a subsequent purge.
        updateQuery = updateQuery.eq("is_deleted", true).eq("relative_path", relativePath).eq("last_seen_at", existingByPath.last_seen_at);
      }
      const { data: updatedRows, error: updateError } = INDEXED_WRITE_MEASUREMENT ? await updateQuery.select("id") : await updateQuery;
      logIndexedWriteResult("public.assets", "ingest-update", 1, updateError ? 0 : INDEXED_WRITE_MEASUREMENT ? updatedRows?.length ?? null : null);

      if (updateError) return err(updateError.message, 500);
      // New file content earns fresh render tries: complete-render counts this
      // asset's failed jobs to decide when to give up.
      if ("file_size" in updateDiff || "modified_at" in updateDiff || "quick_hash" in updateDiff) {
        const { error: resetErr } = await db.from("render_queue").delete()
          .eq("asset_id", existingByPath.id).eq("status", "failed");
        if (resetErr) console.error(`ingest: render failure reset for ${existingByPath.id}: ${resetErr.message}`);
      }
    }

    // processing_queue inserts removed — AI tagging is now handled by the Railway worker

    const relatedGroup = Array.isArray(existingByPath.style_groups) ? existingByPath.style_groups[0] ?? null : existingByPath.style_groups ?? null;
    await assignToStyleGroup(relativePath, existingByPath.id, skuFields, derived, licensing, db, {
      styleGroupId: existingByPath.style_group_id,
      group: relatedGroup as Record<string, unknown> | null,
    }, beforeCutoff);

    return json<IngestReply>({
      ok: true,
      action: "updated",
      asset_id: existingByPath.id,
      licensing,
    });
  }

  // ── 3) New asset ──

  const newAssetRow: AssetInsert = {
    relative_path: relativePath,
    filename,
    file_type: fileType as AssetInsert["file_type"],
    file_size: fileSize,
    width,
    height,
    modified_at: modifiedAt,
    file_created_at: fileCreatedAt || modifiedAt,
    quick_hash: quickHash,
    quick_hash_version: quickHashVersion,
    last_seen_at: new Date().toISOString(),
    thumbnail_url: thumbnailUrl,
    ...(hiresUrl ? { hires_url: hiresUrl } : {}),
    thumbnail_error: thumbnailError,
    ...(nasVolume ? { nas_volume: nasVolume } : {}),
    ...(nasIno ? { nas_ino: nasInoColumn } : {}),
    ...("content_sha256" in body ? { content_sha256: contentSha256 } : {}),
    workflow_status: derived.workflow_status,
    is_licensed: derived.is_licensed,
    ...(pdfPage2Url ? { pdf_page2_url: pdfPage2Url } : {}),
    ...skuFields,
  };
  const { data: newAsset, error: insertError } = await db
    .from("assets")
    .insert(newAssetRow)
    .select("id")
    .single();
  logIndexedWriteResult("public.assets", "ingest-insert", 1, insertError ? 0 : newAsset ? 1 : null);

  if (insertError) return err(insertError.message, 500);

  // processing_queue inserts removed — thumbnails are handled by render_queue trigger,
  // AI tagging by the Railway worker

  await assignToStyleGroup(relativePath, newAsset.id, skuFields, derived, licensing, db, undefined, beforeCutoff);

  // The bridge checks these paths on disk and retires the ones that are gone (#81).
  let staleCandidates: Array<{ id: string; relative_path: string }> = [];
  if (fileSize > 0) {
    try {
      const copies = await findArtworkCopies(db, {
        id: newAsset.id,
        relative_path: relativePath,
        filename,
        quick_hash: quickHash,
        file_size: fileSize,
        is_deleted: false,
        nas_volume: nasVolume,
        nas_ino: nasIno,
        content_sha256: contentSha256,
      }, 20);
      staleCandidates = copies.map(({ id, relative_path }) => ({ id, relative_path }));
    } catch (error) {
      // The insert succeeded. Missing-file reconciliation can retry the lookup.
      console.warn("ingest: stale candidate lookup failed", error);
    }
  }

  return json<IngestReply>({ ok: true, action: "created", stale_candidates: staleCandidates, asset_id: newAsset.id, needs_group_rebuild: true, licensing });
}
