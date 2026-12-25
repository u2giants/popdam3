/**
 * Extracted admin-api handler for purging old assets.
 */

import { refreshStyleGroupCounts } from "../style-group-counts-refresh.ts";
import { err, json } from "../http.ts";
import { countOrThrow } from "../db-result.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";
import { partitionStyleGroupsByOccupancy } from "../style-group-occupancy.ts";

export async function handlePurgeOldAssets(body: Record<string, unknown>) {
  const cutoffDate = typeof body.cutoff_date === "string" ? body.cutoff_date : null;
  if (!cutoffDate) return err("cutoff_date is required");

  const BATCH_SIZE = 200;
  const db = serviceClient();

  // Always query from 0 — deleted rows disappear from results
  const { data: oldAssets, error: fetchErr } = await db
    .from("assets")
    .select("id, style_group_id, modified_at")
    .eq("is_deleted", false)
    .lt("modified_at", cutoffDate)
    .order("id")
    .range(0, BATCH_SIZE - 1);

  if (fetchErr) return err(fetchErr.message, 500);
  if (!oldAssets || oldAssets.length === 0) {
    return json({
      ok: true,
      assets_purged: 0,
      groups_removed: 0,
      groups_updated: 0,
      done: true,
    });
  }

  const assetIds = oldAssets.map((a: any) => a.id);
  const affectedGroupIds = [
    ...new Set(
      oldAssets.map((a: any) => a.style_group_id).filter(Boolean),
    ),
  ] as string[];

  const { error: deleteErr } = await db
    .from("assets")
    .update({ is_deleted: true })
    .in("id", assetIds);
  if (deleteErr) return err(deleteErr.message, 500);

  let groupsRemoved = 0;
  let groupsUpdated = 0;

  if (affectedGroupIds.length > 0) {
    const occ = await partitionStyleGroupsByOccupancy(db, affectedGroupIds);
    if (!occ.ok) return err(`Group occupancy check failed; no groups removed: ${occ.error}`, 500);
    const emptyGroups = occ.empty;
    const nonEmptyGroups = occ.occupied;

    // Delete empty groups
    if (emptyGroups.length > 0) {
      const { error: delGroupErr } = await db
        .from("style_groups")
        .delete()
        .in("id", emptyGroups);
      if (!delGroupErr) groupsRemoved = emptyGroups.length;
    }

    // Refresh counts for non-empty groups
    if (nonEmptyGroups.length > 0) {
      try {
        const r = await refreshStyleGroupCounts(db, nonEmptyGroups);
        if (!r.ok) throw new Error(r.error);
        groupsUpdated = nonEmptyGroups.length;
      } catch (e) {
        console.warn("Failed to refresh style group stats after purge:", e);
      }
    }
  }

  // Check if there are more assets to purge
  const remaining = countOrThrow(
    await db
      .from("assets")
      .select("id", { count: "exact", head: true })
      .eq("is_deleted", false)
      .lt("modified_at", cutoffDate),
    "the number of files left",
  );

  return json({
    ok: true,
    assets_purged: assetIds.length,
    groups_removed: groupsRemoved,
    groups_updated: groupsUpdated,
    done: remaining === 0,
    remaining,
  });
}

// ── handlePurgeExcludedSubfolderAssets ──────────────────────────────
// Soft-deletes assets whose relative_path contains an excluded subfolder
// segment (_old or SAMPLE, case-insensitive exact segment match).
// Follows the same batch + group-cleanup pattern as handlePurgeOldAssets.

export async function handlePurgeExcludedSubfolderAssets() {
  const BATCH_SIZE = 500;
  const db = serviceClient();

  // Two queries (one per pattern) to avoid PostgREST OR regex parsing issues.
  // Both use case-insensitive regex (~*) to match the segment exactly.
  const [q1, q2] = await Promise.all([
    db.from("assets")
      .select("id, style_group_id")
      .eq("is_deleted", false)
      .filter("relative_path", "~*", "(^|/)_old(/|$)")
      .order("id")
      .range(0, BATCH_SIZE - 1),
    db.from("assets")
      .select("id, style_group_id")
      .eq("is_deleted", false)
      .filter("relative_path", "~*", "(^|/)sample(/|$)")
      .order("id")
      .range(0, BATCH_SIZE - 1),
  ]);

  if (q1.error) return err(q1.error.message, 500);
  if (q2.error) return err(q2.error.message, 500);

  // Deduplicate (an asset could match both patterns if path has both)
  const seen = new Set<string>();
  const assets = [...(q1.data ?? []), ...(q2.data ?? [])].filter((a) => {
    if (seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  });

  if (assets.length === 0) {
    return json({ ok: true, assets_purged: 0, groups_removed: 0, groups_updated: 0, done: true });
  }

  const assetIds = assets.map((a: any) => a.id);
  const affectedGroupIds = [
    ...new Set(assets.map((a: any) => a.style_group_id).filter(Boolean)),
  ] as string[];

  const { error: deleteErr } = await db
    .from("assets")
    .update({ is_deleted: true })
    .in("id", assetIds);
  if (deleteErr) return err(deleteErr.message, 500);

  let groupsRemoved = 0;
  let groupsUpdated = 0;

  if (affectedGroupIds.length > 0) {
    const occ = await partitionStyleGroupsByOccupancy(db, affectedGroupIds);
    if (!occ.ok) return err(`Group occupancy check failed; no groups removed: ${occ.error}`, 500);
    const emptyGroups = occ.empty;
    const nonEmptyGroups = occ.occupied;

    if (emptyGroups.length > 0) {
      const { error: delGroupErr } = await db.from("style_groups").delete().in("id", emptyGroups);
      if (!delGroupErr) groupsRemoved = emptyGroups.length;
    }

    if (nonEmptyGroups.length > 0) {
      try {
        const r = await refreshStyleGroupCounts(db, nonEmptyGroups);
        if (!r.ok) throw new Error(r.error);
        groupsUpdated = nonEmptyGroups.length;
      } catch (e) {
        console.warn("Failed to refresh style group stats after excluded-subfolder purge:", e);
      }
    }
  }

  // Check if more remain (batch may not have covered everything)
  const [c1, c2] = await Promise.all([
    db.from("assets").select("id", { count: "exact", head: true }).eq("is_deleted", false).filter("relative_path", "~*", "(^|/)_old(/|$)"),
    db.from("assets").select("id", { count: "exact", head: true }).eq("is_deleted", false).filter("relative_path", "~*", "(^|/)sample(/|$)"),
  ]);
  const remaining = countOrThrow(c1, "the number of files left") + countOrThrow(c2, "the number of files left");

  return json({
    ok: true,
    assets_purged: assetIds.length,
    groups_removed: groupsRemoved,
    groups_updated: groupsUpdated,
    done: remaining === 0,
    remaining,
  });
}
