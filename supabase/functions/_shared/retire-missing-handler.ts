/** agent-api route retire-missing-assets. */
import type { RetireMissingAssetsReply } from "./agent-contract.ts";
import { err, json } from "./http.ts";
import { serviceClient } from "./service-client.ts";
import { RETIRED_MISSING_MARKER, type RetirementIdentity } from "./stale-asset-retirement.ts";
import { findSurvivingCopy, IDENTITY_COLUMNS } from "./surviving-copy.ts";
import { RETIRE_MISSING_CHUNK, retireMissingInChunks } from "./retire-missing-chunks.ts";

//
// The bridge calls this only after a complete scan, with the scan roots
// readable, for records whose file returned ENOENT (#1117). A record is
// hidden only when the same file is proven to live at another path: a live
// record with the same identity (filename, size, quick_hash) whose pair
// passes staleRetirementRefusal (#1198). A file with no surviving copy keeps
// its record — artwork deleted from the NAS must not disappear from PopDAM
// (owner ruling 2026-11-19). Soft delete only: a file that returns at the
// same path revives the record on its next ingest.

const RETIRE_MISSING_MAX_BATCH = 100;
const SURVIVOR_LOOKUP_CONCURRENCY = 8;

export async function handleRetireMissingAssets(body: Record<string, unknown>) {
  const items = body.assets;
  const clearIds = Array.isArray(body.clear_missing_flags) ? (body.clear_missing_flags as unknown[]).filter((id): id is string => typeof id === "string") : [];
  if (clearIds.length > RETIRE_MISSING_MAX_BATCH) return err(`clear_missing_flags exceeds maximum batch size of ${RETIRE_MISSING_MAX_BATCH}`);
  // A clear-only call (the walk saw files whose "no longer on the NAS" mark is
  // stale) carries no missing records; anything else must.
  if ((!Array.isArray(items) || items.length === 0) && clearIds.length === 0) {
    return err("assets must be a non-empty array (or clear_missing_flags)");
  }
  if (Array.isArray(items) && items.length > RETIRE_MISSING_MAX_BATCH) {
    return err(`assets exceeds maximum batch size of ${RETIRE_MISSING_MAX_BATCH}`);
  }
  const wanted = new Map<string, string>();
  for (const item of (items ?? []) as Array<Record<string, unknown>>) {
    if (typeof item?.asset_id !== "string" || typeof item?.confirmed_absent_path !== "string") {
      return err("each asset needs asset_id and confirmed_absent_path");
    }
    wanted.set(item.asset_id, item.confirmed_absent_path);
  }
  const scanMissing = body.scan_missing_ids ?? [];
  if (!Array.isArray(scanMissing) || !scanMissing.every((id) => typeof id === "string")) return err("invalid scan_missing_ids");
  // Current-batch paths are rechecked below, so a changed path can still prove a move.
  const otherMissing = new Set<string>(scanMissing.filter((id) => !wanted.has(id)));
  const ids = [...wanted.keys()];
  const db = serviceClient();

  const { data: rows, error: readError } = ids.length
    ? await db
      .from("assets")
      .select(IDENTITY_COLUMNS)
      .in("id", ids)
    : { data: [], error: null };
  if (readError) return err(readError.message, 500);

  const { data: checkouts, error: checkoutError } = ids.length
    ? await db
      .from("asset_checkouts")
      .select("asset_id")
      .in("asset_id", ids)
      .is("checked_in_at", null)
    : { data: [], error: null };
  if (checkoutError) return err(checkoutError.message, 500);
  const checkedOut = new Set((checkouts ?? []).map((c: { asset_id: string }) => c.asset_id));

  const skipped: Record<string, number> = {};
  const skip = (reason: string) => {
    skipped[reason] = (skipped[reason] ?? 0) + 1;
  };
  const eligible: RetirementIdentity[] = [];
  // Records still at a path confirmed gone: none of them can prove another's move (#1215).
  const absentIds: string[] = [];
  const found = new Set<string>();
  for (const row of (rows ?? []) as RetirementIdentity[]) {
    found.add(row.id);
    if (row.is_deleted) {
      skip("not_live");
      continue;
    }
    if (row.relative_path !== wanted.get(row.id)) {
      skip("path_changed_since_check");
      continue;
    }
    absentIds.push(row.id);
    if (checkedOut.has(row.id)) {
      skip("open_checkout");
      continue;
    }
    eligible.push(row);
  }
  for (const id of ids) if (!found.has(id)) skip("not_found");

  // Proof gate (#1198): hide only records whose file survives at another live
  // path. Everything else keeps its record, is reported as kept, and is marked
  // "no longer on the NAS" via file_missing_at (owner ruling 2026-11-19).
  const retireRows: Array<{ id: string; relative_path: string }> = [];
  const keptIds: string[] = [];
  for (let i = 0; i < eligible.length; i += SURVIVOR_LOOKUP_CONCURRENCY) {
    const chunk = eligible.slice(i, i + SURVIVOR_LOOKUP_CONCURRENCY);
    const proofs = await Promise.all(chunk.map(async (row) => {
      try {
        return await findSurvivingCopy(db, row, absentIds, otherMissing);
      } catch (e) {
        return e as Error;
      }
    }));
    for (let j = 0; j < chunk.length; j++) {
      const proof = proofs[j];
      if (proof instanceof Error) return err(proof.message, 500);
      if (!proof) {
        skip("no_surviving_copy");
        keptIds.push(chunk[j].id);
        continue;
      }
      retireRows.push({ id: chunk[j].id, relative_path: chunk[j].relative_path });
    }
  }

  // "No longer on the NAS" marking: only transitions are written (the columns
  // are trigger-heavy), so an already-marked record keeps its original stamp
  // and a seen file's mark is cleared by the bridge's clear list below.
  let flagged = 0;
  let cleared = 0;
  for (let i = 0; i < keptIds.length; i += RETIRE_MISSING_CHUNK) {
    const { data, error } = await db
      .from("assets")
      .update({ file_missing_at: new Date().toISOString() })
      .in("id", keptIds.slice(i, i + RETIRE_MISSING_CHUNK))
      .is("file_missing_at", null)
      .select("id");
    if (error) {
      return json<RetireMissingAssetsReply>({ ok: true, retired: 0, kept: keptIds.length, flagged, cleared, skipped, partial: true, error: error.message });
    }
    flagged += (data ?? []).length;
  }
  for (let i = 0; i < clearIds.length; i += RETIRE_MISSING_CHUNK) {
    const { data, error } = await db
      .from("assets")
      .update({ file_missing_at: null })
      .in("id", clearIds.slice(i, i + RETIRE_MISSING_CHUNK))
      .not("file_missing_at", "is", null)
      .select("id");
    if (error) {
      return json<RetireMissingAssetsReply>({ ok: true, retired: 0, kept: keptIds.length, flagged, cleared, skipped, partial: true, error: error.message });
    }
    cleared += (data ?? []).length;
  }

  const outcome = await retireMissingInChunks(retireRows, {
    insertHistory: async (rows) => {
      const { data, error } = await db
        .from("asset_path_history")
        .insert(rows.map((r) => ({ ...r, new_relative_path: RETIRED_MISSING_MARKER })))
        .select("id");
      return { ids: ((data ?? []) as Array<{ id: string }>).map((r) => r.id), error: error?.message };
    },
    softDelete: async (assetIds) => {
      const { data, error } = await db
        .from("assets")
        .update({ is_deleted: true })
        .in("id", assetIds)
        .eq("is_deleted", false)
        .select("id");
      return { ids: ((data ?? []) as Array<{ id: string }>).map((r) => r.id), error: error?.message };
    },
    deleteHistory: async (historyIds) => {
      if (historyIds.length === 0) return {};
      const { error } = await db.from("asset_path_history").delete().in("id", historyIds);
      return { error: error?.message };
    },
  });
  const kept = skipped["no_surviving_copy"] ?? 0;
  console.log(
    `[retire-missing-assets] retired ${outcome.retired} (proven moves), kept ${kept} (no surviving copy), flagged ${flagged} missing, cleared ${cleared}, skipped ${
      JSON.stringify(skipped)
    }${outcome.error ? `, stopped: ${outcome.error}` : ""}`,
  );
  // Work done before a failure is reported, not lost: a 500 would make the
  // bridge retry rows already retired and hide the count.
  return json<RetireMissingAssetsReply>({
    ok: true,
    retired: outcome.retired,
    kept,
    flagged,
    cleared,
    skipped,
    ...(outcome.error ? { partial: true, error: outcome.error } : {}),
  });
}
