/**
 * Extracted admin-api handler that restores records the missing-file step hid
 * in error (#1198, owner ruling 2026-11-19: artwork deleted from the NAS must
 * not disappear from PopDAM).
 *
 * Restores one record only when every guard holds:
 *  - it is hidden and the missing-file step was the last thing that hid it: the
 *    LATEST asset_path_history row is `retired-missing-from-nas` and the record
 *    was not seen since, the same rule ingest uses to revive. A record hidden
 *    again later (a purge) stays hidden;
 *  - no live record holds the same file at another path (findSurvivingCopy),
 *    so a restore can never create a second live record for the same file;
 *  - no earlier id in the same request shares its identity (same reason).
 * The survivor check repeats right before each write. Send batches one after
 * another: two calls at the same moment could still both restore one file.
 *
 * Writes in chunks of 10 (per-row search-index triggers make bigger UPDATEs
 * time out), ledger row first with compensation delete on failure — the same
 * discipline as retire-missing-chunks. The ledger row is
 * `restored-no-surviving-copy`; re-hiding the restore is flipping is_deleted
 * back for records whose last ledger row says that.
 */
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { RETIRED_MISSING_MARKER, type RetirementIdentity, revivalSeenAt } from "../stale-asset-retirement.ts";
import { findSurvivingCopy, IDENTITY_COLUMNS } from "../surviving-copy.ts";

export const RESTORED_LEDGER = "restored-no-surviving-copy";
const MAX_IDS = 200;
const RESTORE_CHUNK = 10;

export async function handleRestoreMissingAssets(body: Record<string, unknown>) {
  const ids = body.asset_ids;
  if (!Array.isArray(ids) || ids.length === 0) return err("asset_ids must be a non-empty array");
  if (ids.length > MAX_IDS) return err(`asset_ids exceeds maximum batch size of ${MAX_IDS}`);
  if (!ids.every((id) => typeof id === "string")) return err("each asset id must be a string");
  const db = serviceClient();

  const { data: rows, error: readError } = await db
    .from("assets")
    .select(`${IDENTITY_COLUMNS}, last_seen_at`)
    .in("id", ids as string[]);
  if (readError) return err(readError.message, 500);

  const skipped: Record<string, number> = {};
  const skip = (reason: string) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
  };

  const candidates: RetirementIdentity[] = [];
  const seenIdentities = new Set<string>();
  const found = new Set<string>();
  for (const row of (rows ?? []) as Array<RetirementIdentity & { last_seen_at: string }>) {
    found.add(row.id);
    if (!row.is_deleted) {
      skip("not_hidden");
      continue;
    }
    const { data: marker, error: markerError } = await db
      .from("asset_path_history")
      .select("new_relative_path, detected_at")
      .eq("asset_id", row.id)
      .order("detected_at", { ascending: false })
      .limit(1);
    if (markerError) return err(markerError.message, 500);
    const latest = marker?.[0] ?? null;
    if (latest?.new_relative_path !== RETIRED_MISSING_MARKER || !revivalSeenAt(latest, row.last_seen_at, Date.now())) {
      skip("latest_not_missing_marker");
      continue;
    }
    const survivor = await findSurvivingCopy(db, row);
    if (survivor) {
      skip("surviving_copy");
      continue;
    }
    // A renamed copy shares only the full-content hash.
    const keys = [
      ...(row.content_sha256 ? [row.content_sha256] : []),
      ...(row.filename && row.file_size && row.quick_hash ? [`${row.filename}\0${row.file_size}\0${row.quick_hash}`] : []),
    ];
    if (keys.some((key) => seenIdentities.has(key))) {
      skip("duplicate_in_request");
      continue;
    }
    for (const key of keys) seenIdentities.add(key);
    candidates.push(row);
  }
  for (const id of ids as string[]) if (!found.has(id)) skip("not_found");

  let restored = 0;
  for (let i = 0; i < candidates.length; i += RESTORE_CHUNK) {
    const chunk: RetirementIdentity[] = [];
    try {
      for (const row of candidates.slice(i, i + RESTORE_CHUNK)) {
        if (await findSurvivingCopy(db, row)) skip("surviving_copy_late");
        else chunk.push(row);
      }
    } catch (e) {
      return json({ ok: true, restored, skipped, partial: true, error: (e as Error).message });
    }
    if (chunk.length === 0) continue;
    const { data: ledger, error: ledgerError } = await db
      .from("asset_path_history")
      .insert(chunk.map((r) => ({
        asset_id: r.id,
        old_relative_path: RETIRED_MISSING_MARKER,
        new_relative_path: RESTORED_LEDGER,
      })))
      .select("id, asset_id");
    if (ledgerError) return json({ ok: true, restored, skipped, partial: true, error: ledgerError.message });
    const { data: updated, error: updateError } = await db
      .from("assets")
      .update({ is_deleted: false })
      .in("id", chunk.map((r) => r.id))
      .eq("is_deleted", true)
      .select("id");
    if (updateError || (updated ?? []).length !== chunk.length) {
      // The write may have committed (a timeout) or changed only some rows. Drop
      // the ledger entry only for records that are confirmed still hidden.
      let error = updateError?.message ?? "restore mismatch";
      const { data: after, error: rereadError } = await db.from("assets").select("id, is_deleted").in("id", chunk.map((r) => r.id));
      if (rereadError) error += `; outcome unknown: ${rereadError.message}`;
      const current = (after ?? []) as Array<{ id: string; is_deleted: boolean }>;
      const stillHidden = new Set(current.filter((r) => r.is_deleted).map((r) => r.id));
      restored += current.length - stillHidden.size;
      const ledgerIds = ((ledger ?? []) as Array<{ id: string; asset_id: string }>).filter((l) => stillHidden.has(l.asset_id)).map((l) => l.id);
      if (ledgerIds.length) {
        const { error: cleanupError } = await db.from("asset_path_history").delete().in("id", ledgerIds);
        if (cleanupError) error += `; ledger cleanup failed: ${cleanupError.message}`;
      }
      return json({ ok: true, restored, skipped, partial: true, error });
    }
    restored += (updated as Array<{ id: string }>).length;
  }
  console.log(`[restore-missing-assets] restored ${restored}, skipped ${JSON.stringify(skipped)}`);
  return json({ ok: true, restored, skipped });
}
