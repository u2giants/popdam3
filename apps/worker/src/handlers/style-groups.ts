/**
 * Style group rebuild, reconcile, and cleanup handlers — persistent worker version.
 *
 * Ports logic from:
 *   supabase/functions/_shared/admin-handlers/style-group-handlers.ts
 *
 * Key differences from edge function version:
 *   - No MAX_AUTO_RESUME_ATTEMPTS ceiling — worker runs until done
 *   - No 45s time budget — each stage runs to completion before returning
 *   - Same Supabase RPCs (they already exist in the DB)
 *   - Same REBUILD_STYLE_GROUPS_STATE schema in admin_config
 */

import { createHash } from "node:crypto";
import { db, type DB } from "../supabase.js";
import { logger } from "../logger.js";
import type { BatchResult, OpState } from "../types.js";
import { linkLateJoinCharacters } from "./late-join-characters.js";
import { orNull } from "../db-values.js";

const STATE_KEY = "REBUILD_STYLE_GROUPS_STATE";
const DEFAULT_CLEAR_BATCH = 1000;
const DEFAULT_CLEAR_MIN_BATCH = 200;
const GROUP_DELETE_BATCH = 200;
const DEFAULT_REBUILD_BATCH = 100;
// These were 25 and 5 under the old 45s edge function. The persistent worker
// has no timeout constraint, so larger batches reduce DB round-trips significantly.
const COUNTS_BATCH = 100;
const PRIMARIES_BATCH = 25;

export type RebuildState = {
  watermark?: RebuildWatermark;
  stage: "clear_assets" | "delete_groups" | "rebuild_assets" | "finalize_stats";
  last_asset_id?: string | null;
  last_group_id?: string | null;
  last_rebuild_asset_id?: string | null;
  last_stats_group_id?: string | null;
  total_assets?: number;
  total_groups?: number;
  total_groups_before_delete?: number;
  total_processed?: number;
  started_at?: string;
  stage_started_at?: string;
  finalize_sub?: string;
  finalize_cursor?: number;
  counts_processed?: number;
  primaries_processed?: number;
  /** Creation time of the newest group already counted as created. */
  last_group_created_at?: string | null;
};

export type RebuildWatermark = {
  run_id: string;
  changed_since: string | null;
  changed_cutoff: string;
  rebuild_mode: "full" | "incremental";
};

type SafeRebuildIdentity = {
  run_id: string | null;
  changed_since: string | null;
  changed_cutoff: string | null;
  rebuild_mode: RebuildWatermark["rebuild_mode"] | null;
};

function checkpointCursor(state: RebuildState): { field: string; value: string | number | null; substage?: string } {
  switch (state.stage) {
    case "clear_assets": return { field: "last_asset_id", value: state.last_asset_id ?? null };
    case "delete_groups": return { field: "last_group_id", value: state.last_group_id ?? null };
    case "finalize_stats": return { field: "last_stats_group_id", value: state.last_stats_group_id ?? null, substage: state.finalize_sub ?? "counts" };
    case "rebuild_assets": return { field: "last_rebuild_asset_id", value: state.last_rebuild_asset_id ?? null };
  }
}

export function hashCursorCheckpoint(scope: "stage" | "operation", stage: string, field: string, cursor: string | number | null, substage?: string): string {
  const canonical = JSON.stringify(["popdam-style-group-checkpoint-v1", scope, stage, field, substage ?? null, typeof cursor, cursor]);
  return createHash("sha256").update(canonical).digest("hex");
}

export function safeRebuildWatermark(op: OpState): SafeRebuildIdentity {
  const params = op.params;
  const since = params?.changed_since;
  const cutoff = params?.changed_cutoff;
  const mode = params?.rebuild_mode;
  return {
    run_id: typeof op.run_id === "string" ? op.run_id : null,
    changed_since: since === null || typeof since === "string" && Number.isFinite(Date.parse(since)) ? since : null,
    changed_cutoff: typeof cutoff === "string" && Number.isFinite(Date.parse(cutoff)) ? cutoff : null,
    rebuild_mode: mode === "full" || mode === "incremental" ? mode : null,
  };
}

function logCheckpoint(event: "batch_started" | "rpc_failed" | "checkpoint_saved" | "checkpoint_cleared", op: OpState, state: RebuildState, cursor = checkpointCursor(state), after?: RebuildState): void {
  const identity = safeRebuildWatermark(op);
  const afterCursor = after ? checkpointCursor(after) : undefined;
  const meta = {
    event,
    ...identity,
    auto_resume_attempts: op.auto_resume_attempts ?? 0,
    stage: state.stage,
    ...(cursor.substage ? { substage: cursor.substage } : {}),
    cursor_sha256: hashCursorCheckpoint("stage", state.stage, cursor.field, cursor.value, cursor.substage),
    ...(after && afterCursor ? {
      next_stage: after.stage,
      next_cursor_sha256: hashCursorCheckpoint("stage", after.stage, afterCursor.field, afterCursor.value, afterCursor.substage),
    } : {}),
  };
  const msg = `rebuild-style-groups: ${event.replaceAll("_", " ")}`;
  if (event === "rpc_failed") logger.error(msg, meta);
  else logger.info(msg, meta);
}

export function rebuildWatermark(op: OpState): RebuildWatermark | undefined {
  if (op.params?.watermark_protocol === undefined) return undefined;
  if (op.params.watermark_protocol !== 1 || !op.run_id) throw new Error("Invalid scheduled rebuild protocol/run identity");
  const { changed_since, changed_cutoff, rebuild_mode } = op.params;
  if (typeof changed_cutoff !== "string" || !Number.isFinite(Date.parse(changed_cutoff))) throw new Error("Invalid scheduled rebuild cutoff");
  if (rebuild_mode !== "full" && rebuild_mode !== "incremental") throw new Error("Invalid scheduled rebuild mode");
  if (rebuild_mode === "full" ? changed_since !== null : typeof changed_since !== "string" || !Number.isFinite(Date.parse(changed_since)) || Date.parse(changed_since) >= Date.parse(changed_cutoff)) throw new Error("Invalid scheduled rebuild lower bound");
  return { run_id: op.run_id, changed_since: changed_since as string | null, changed_cutoff, rebuild_mode };
}

export function bindRebuildWatermark(state: RebuildState, op: OpState, fresh: boolean): RebuildState {
  const watermark = rebuildWatermark(op);
  const saved = state.watermark ?? undefined;
  const sameIdentity = saved === undefined && watermark === undefined ||
    saved !== undefined && typeof saved === "object" && watermark !== undefined &&
    saved.run_id === watermark.run_id && saved.changed_since === watermark.changed_since &&
    saved.changed_cutoff === watermark.changed_cutoff && saved.rebuild_mode === watermark.rebuild_mode;
  if (!fresh && !sameIdentity) throw new Error("Rebuild resume bounds/run identity changed; restart explicitly");
  return { ...state, watermark };
}

export function rebuildRpcArgs(state: RebuildState, batchSize: number): Record<string, unknown> {
  return { p_last_asset_id: state.last_rebuild_asset_id ?? null, p_batch_size: batchSize,
    ...(state.watermark ? { p_changed_since: state.watermark.changed_since } : {}) };
}

export function rebuildProcessedRows(row: Record<string, unknown>, watermark: RebuildWatermark | undefined, legacyBatch: number): number {
  if (!watermark) return legacyBatch;
  if (!Number.isInteger(row.rows_examined) || Number(row.rows_examined) < 0) throw new Error("Differential rebuild returned no valid selected-row count");
  return Number(row.rows_examined);
}

export function formatError(e: unknown, http?: { status?: number | null; statusText?: string | null }): string {
  const httpParts = [
    http?.status ? `http_status=${String(http.status)}` : null,
    http?.statusText ? `http_status_text=${String(http.statusText)}` : null,
  ].filter(Boolean) as string[];

  if (e && typeof e === "object") {
    const err = e as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
    const parts = [
      err.message ? String(err.message) : null,
      err.code ? `code=${String(err.code)}` : null,
      err.details ? `details=${String(err.details)}` : null,
      err.hint ? `hint=${String(err.hint)}` : null,
    ].filter(Boolean) as string[];
    if (parts.length > 0) return [...parts, ...httpParts].join(" | ");
    // PostgREST returns no body on a HEAD request, so every field can be blank.
    // The HTTP status is then the only thing that says what went wrong.
    return [
      "Database error supplied no message",
      ...httpParts,
    ].join(" | ");
  }
  const fallback = String(e ?? "").trim();
  if (fallback) return [fallback, ...httpParts].join(" | ");
  return ["Database error supplied no message", ...httpParts].join(" | ");
}

/**
 * Row count for progress reporting only.
 *
 * Uses PostgREST's "planned" count (the planner's row estimate) rather than an
 * exact count: exact counting `assets where is_deleted = false` scans ~135k
 * index entries with ~69k heap fetches, which measured 1.1 s warm and 14.9 s
 * cold against the 8 s statement_timeout inherited from `authenticator`. On
 * 2026-09-06 that killed the whole nightly rebuild before it processed a single
 * asset.
 *
 * `head` is deliberately false: a HEAD response carries no body, so a PostgREST
 * error arrives with every field blank and the failure cannot describe itself.
 */
async function countRowsForProgress(
  table: "assets" | "style_groups",
  applyFilters: boolean,
  client: DB = db(),
): Promise<{ count: number | null; error: string | null }> {
  let q = client.from(table).select("id", { count: "planned", head: false }).limit(0);
  if (applyFilters) q = q.eq("is_deleted", false);
  const res = await q;
  if (res.error) {
    return {
      count: null,
      error: formatError(res.error, { status: res.status, statusText: res.statusText }),
    };
  }
  return { count: res.count ?? null, error: null };
}

/** How far the worker's clock may run ahead of the database's. */
const CLOCK_MARGIN_MS = 2000;

/**
 * How many of the groups a rebuild batch wrote are new. The database function
 * returns created and refreshed groups as one number, so this counts the groups
 * created since the batch began, after the newest one already counted. A group
 * an upload creates in those same seconds can be counted too, never more than
 * the batch wrote. For the closing message only, so a failed read is "unknown"
 * and never stops the rebuild.
 */
async function countCreatedGroups(
  client: DB, written: number, batchStarted: number, lastCounted: string | null | undefined,
): Promise<{ added?: number; last?: string | null }> {
  if (written === 0) return { added: 0, last: lastCounted };
  const from = batchStarted - CLOCK_MARGIN_MS;
  const since = lastCounted && Date.parse(lastCounted) > from ? lastCounted : new Date(from).toISOString();
  try {
    const { data, count, error } = await client.from("style_groups")
      .select("created_at", { count: "exact" }).gt("created_at", since)
      .order("created_at", { ascending: false }).limit(1);
    if (!error && typeof count === "number") {
      return { added: Math.min(count, written), last: data?.[0]?.created_at ?? lastCounted };
    }
    logger.warn("rebuild-style-groups: created groups not counted", { error: formatError(error) });
  } catch (error) {
    logger.warn("rebuild-style-groups: created groups not counted", { error: formatError(error) });
  }
  return { last: lastCounted };
}

function isStatementTimeout(msg: string): boolean {
  return msg.includes("57014") || msg.toLowerCase().includes("statement timeout") || msg.toLowerCase().includes("lock timeout");
}

function formatBatchError(context: {
  rpc: string;
  stage: RebuildState["stage"] | "reconcile_stats";
  substage?: string;
  cursor?: string | number | null;
  batchSize?: number;
  elapsedMs?: number;
  rawError: string;
}): string {
  const fields = [
    `rpc=${context.rpc}`,
    `stage=${context.stage}`,
    context.substage ? `substage=${context.substage}` : null,
    context.cursor !== undefined ? `cursor=${context.cursor ?? "null"}` : null,
    context.batchSize !== undefined ? `batch_size=${context.batchSize}` : null,
    context.elapsedMs !== undefined ? `elapsed_ms=${context.elapsedMs}` : null,
  ].filter(Boolean);

  return `Database RPC batch failed (${fields.join(", ")})\n${context.rawError}`;
}

class CheckpointStoreError extends Error {
  constructor(readonly action: "read" | "save" | "delete", message: string, readonly stage: RebuildState["stage"] = "rebuild_assets") {
    super(`Rebuild checkpoint ${action} failed: ${message}`);
    this.name = "CheckpointStoreError";
  }
}

async function saveState(client: DB, state: RebuildState): Promise<void> {
  const { error } = await client.from("admin_config").upsert({
    key: STATE_KEY,
    value: state,
    updated_at: new Date().toISOString(),
    updated_by: null,
  });
  if (error) throw new CheckpointStoreError("save", formatError(error), state.stage);
}

async function clearState(client: DB): Promise<void> {
  const { error } = await client.from("admin_config").delete().eq("key", STATE_KEY);
  if (error) throw new CheckpointStoreError("delete", formatError(error), "delete_groups");
}

export function normalizeRebuildState(state: RebuildState | null): RebuildState {
  return {
    // A fresh run starts at rebuild_assets. rebuild_style_groups_batch is an
    // idempotent upsert on sku that also ungroups assets whose path no longer
    // yields a SKU, so clearing every asset and deleting every group first is
    // unnecessary - and it destroyed every column that lives only on the group
    // (item_description, group AI profile, rich_metadata, cover choice, and the
    // ON DELETE CASCADE child rows) every night.
    watermark: state?.watermark,
    stage: state?.stage ?? "rebuild_assets",
    last_asset_id: state?.last_asset_id ?? null,
    last_group_id: state?.last_group_id ?? null,
    last_rebuild_asset_id: state?.last_rebuild_asset_id ?? null,
    last_stats_group_id: state?.last_stats_group_id ?? null,
    total_assets: state?.total_assets,
    total_groups: state?.total_groups,
    total_groups_before_delete: state?.total_groups_before_delete,
    total_processed: state?.total_processed ?? 0,
    started_at: state?.started_at ?? new Date().toISOString(),
    finalize_sub: state?.finalize_sub,
    finalize_cursor: state?.finalize_cursor,
    counts_processed: state?.counts_processed,
    primaries_processed: state?.primaries_processed,
    last_group_created_at: state?.last_group_created_at,
  };
}

// ── Set-based empty-group check ──────────────────────────────────────────────
// One paged query over live member assets for the whole candidate batch instead
// of one exact count per group. Pages until exhausted so the PostgREST row cap
// can never hide a live member (which would wrongly delete a non-empty group).
const LIVE_MEMBER_PAGE = 1000;

export async function findEmptyGroupIds(
  untyped: { from: (t: string) => unknown },
  ids: string[],
): Promise<{ emptyIds: string[]; error?: unknown }> {
  const client = untyped as Pick<DB, "from">;
  if (ids.length === 0) return { emptyIds: [] };
  const live = new Set<string>();
  let lastAssetId: string | null = null;
  for (;;) {
    let q = client
      .from("assets")
      .select("id, style_group_id")
      .in("style_group_id", ids)
      .eq("is_deleted", false)
      .order("id", { ascending: true })
      .limit(LIVE_MEMBER_PAGE);
    if (lastAssetId) q = q.gt("id", lastAssetId);
    const { data, error } = await q;
    if (error) return { emptyIds: [], error };
    const rows = (data ?? []) as Array<{ id: string; style_group_id: string }>;
    for (const r of rows) live.add(r.style_group_id);
    if (rows.length < LIVE_MEMBER_PAGE || live.size === ids.length) break;
    lastAssetId = rows[rows.length - 1].id;
  }
  return { emptyIds: ids.filter((id) => !live.has(id)) };
}

// ── Rebuild handler — called from operation-loop per batch ───────────────────

export async function handleRebuildStyleGroups(opState: OpState, client: DB = db()): Promise<BatchResult> {
  try {
    return await handleRebuildStyleGroupsWithClient(opState, client);
  } catch (error) {
    if (!(error instanceof CheckpointStoreError)) throw error;
    return {
      ok: false,
      done: false,
      error: error.message,
      error_code: `checkpoint_${error.action}_failed`,
      error_stage: error.stage,
    };
  }
}

async function handleRebuildStyleGroupsWithClient(opState: OpState, client: DB): Promise<BatchResult> {
  const forceRestart = opState.cursor === 0 && !opState.params?.resumed;

  // Load tunable knobs from admin_config
  let clearBatch = DEFAULT_CLEAR_BATCH;
  let clearMinBatch = DEFAULT_CLEAR_MIN_BATCH;
  let rebuildBatch = DEFAULT_REBUILD_BATCH;
  try {
    const { data: knobRows, error: knobError } = await client
      .from("admin_config")
      .select("key, value")
      .in("key", ["CLEAR_ASSET_BATCH_SIZE", "CLEAR_ASSET_MIN_BATCH_SIZE", "REBUILD_ASSET_BATCH_SIZE"]);
    if (knobError) logger.warn("rebuild-style-groups: batch sizes not read, using the defaults", { error_code: knobError.code });

    for (const row of knobRows ?? []) {
      const val = row?.value;
      const num = typeof val === "number" ? val : (typeof val === "object" && val !== null && "value" in val ? Number((val as { value: unknown }).value) : parseInt(String(val), 10));
      if (row.key === "CLEAR_ASSET_BATCH_SIZE" && Number.isFinite(num) && num > 0) clearBatch = num;
      if (row.key === "CLEAR_ASSET_MIN_BATCH_SIZE" && Number.isFinite(num) && num > 0) clearMinBatch = num;
      if (row.key === "REBUILD_ASSET_BATCH_SIZE" && Number.isFinite(num) && num > 0) rebuildBatch = num;
    }
    clearMinBatch = Math.max(1, Math.min(clearMinBatch, clearBatch));
  } catch { /* defaults are fine */ }

  // Load existing state
  const { data: existingStateRow, error: stateReadError } = await client
    .from("admin_config")
    .select("value")
    .eq("key", STATE_KEY)
    .maybeSingle();
  if (stateReadError) throw new CheckpointStoreError("read", formatError(stateReadError));

  let state = (existingStateRow?.value as RebuildState | null) ?? null;

  const fresh = forceRestart || !state;
  try {
    state = bindRebuildWatermark(normalizeRebuildState(fresh ? null : state), opState, fresh);
  } catch (error) {
    return { ok: false, done: false, error: formatError(error), error_stage: "rebuild_assets" };
  }
  if (fresh) {
    await saveState(client, state);
  }

  state = normalizeRebuildState(state);

  // Count total assets once. Progress reporting only - never fatal.
  if (typeof state.total_assets !== "number") {
    const { count, error: countErr } = await countRowsForProgress("assets", true, client);
    if (countErr) {
      logger.warn("rebuild-style-groups: asset count unavailable, continuing without a progress total", {
        query: "assets_planned_count",
        stage: "clear_assets",
        error: countErr,
      });
    }
    state.total_assets = count ?? 0;
    await saveState(client, state);
  }

  // Legacy compat
  if (state.stage === "rebuild_assets" && state.last_rebuild_asset_id === undefined) {
    state = { ...state, stage: "rebuild_assets", last_rebuild_asset_id: null, last_stats_group_id: null };
    await saveState(client, state);
  }

  logger.info("rebuild-style-groups: batch start", { stage: state.stage, total_assets: state.total_assets, total_processed: state.total_processed });
  logCheckpoint("batch_started", opState, state);

  // ── Stage 1: clear style_group_id ─────────────────────────────────
  if (state.stage === "clear_assets") {
    let batchSize = Math.max(clearMinBatch, clearBatch);
    let result: { cleared_count?: number; last_id?: string | null; has_more?: boolean } | null = null;

    while (batchSize >= clearMinBatch) {
      const started = Date.now();
      let rpcResult: unknown;
      let rpcErr: unknown;
      try {
        const res = await client.rpc("clear_style_group_batch", {
          p_last_id: orNull(state.last_asset_id ?? null),
          p_batch_size: batchSize,
        });
        rpcResult = res.data;
        rpcErr = res.error;
      } catch (e) {
        rpcErr = e;
      }
      const elapsedMs = Date.now() - started;

      if (!rpcErr) {
        result = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
        break;
      }

      const msg = formatError(rpcErr);
      const detailedError = formatBatchError({
        rpc: "clear_style_group_batch",
        stage: "clear_assets",
        cursor: state.last_asset_id ?? null,
        batchSize,
        elapsedMs,
        rawError: msg,
      });
      if (!isStatementTimeout(msg) || batchSize === clearMinBatch) {
        logCheckpoint("rpc_failed", opState, state);
        logger.error("rebuild-style-groups: RPC batch failed", {
          rpc: "clear_style_group_batch",
          stage: "clear_assets",
          cursor: state.last_asset_id ?? null,
          batchSize,
          elapsedMs,
          error: msg,
        });
        return { ok: false, done: false, error: detailedError, error_stage: "clear_assets" };
      }

      const nextBatch = Math.max(clearMinBatch, Math.floor(batchSize / 2));
      logger.warn("rebuild: clear_assets timeout, reducing batch", {
        rpc: "clear_style_group_batch",
        cursor: state.last_asset_id ?? null,
        batchSize,
        nextBatch,
        elapsedMs,
        error: msg,
      });
      if (nextBatch === batchSize) break;
      batchSize = nextBatch;
    }

    if (!result) {
      return { ok: false, done: false, error: "clear_assets failed after adaptive retries", error_stage: "clear_assets" };
    }

    const hasMore = result.has_more ?? false;

    let totalGroupsBeforeDelete: number | undefined;
    if (!hasMore) {
      const { count, error: sgCountErr } = await countRowsForProgress("style_groups", false, client);
      if (sgCountErr) {
        logger.warn("rebuild-style-groups: style group count unavailable", {
          query: "style_groups_planned_count",
          stage: "clear_assets",
          error: sgCountErr,
        });
      }
      totalGroupsBeforeDelete = count ?? undefined;
    }

    const nextState: RebuildState = !hasMore
      ? { ...state, stage: "rebuild_assets", last_asset_id: null, last_rebuild_asset_id: null, total_groups_before_delete: totalGroupsBeforeDelete, stage_started_at: new Date().toISOString() }
      : { ...state, stage: "clear_assets", last_asset_id: result.last_id ?? null };

    await saveState(client, nextState);
    logCheckpoint("checkpoint_saved", opState, state, checkpointCursor(state), nextState);

    return {
      ok: true,
      done: false,
      stage: "clear_assets",
      cleared_assets: result.cleared_count ?? 0,
      nextOffset: (typeof opState.cursor === "number" ? opState.cursor : 0) + 1,
      total_processed: nextState.total_processed ?? 0,
      total_assets: nextState.total_assets ?? 0,
    };
  }

  // ── Stage 5: prune groups left with no live member asset ──────────
  // Runs AFTER finalize_stats has recomputed asset_count. Only groups whose
  // count is 0 AND that an exact re-check confirms empty are deleted; groups that
  // still own assets keep their id and every group-only column.
  if (state.stage === "delete_groups") {
    let q = client.from("style_groups").select("id").eq("asset_count", 0).order("id", { ascending: true }).limit(GROUP_DELETE_BATCH);
    if (state.last_group_id) q = q.gt("id", state.last_group_id);

    const { data: rows, error: fetchErr } = await q;
    if (fetchErr) return { ok: false, done: false, error: formatError(fetchErr), error_stage: "delete_groups" };

    const ids = (rows ?? []).map((r: { id: string }) => r.id);
    const { emptyIds, error: liveErr } = await findEmptyGroupIds(client, ids);
    if (liveErr) return { ok: false, done: false, error: formatError(liveErr), error_stage: "delete_groups" };
    if (emptyIds.length > 0) {
      const { error: delErr } = await client.from("style_groups").delete().in("id", emptyIds);
      if (delErr) return { ok: false, done: false, error: formatError(delErr), error_stage: "delete_groups" };
    }

    const reachedEnd = ids.length < GROUP_DELETE_BATCH;
    if (reachedEnd) {
      // Extra links must never fail the rebuild; the weekly full run looks back over a missed night.
      try {
        const filesLinked = await linkLateJoinCharacters(client);
        logger.info("rebuild-style-groups: late-join character links", { files_linked: filesLinked });
      } catch (error) {
        logger.warn("rebuild-style-groups: late-join character links skipped", { error: formatError(error) });
      }
      await clearState(client);
      logCheckpoint("checkpoint_cleared", opState, state);
      return {
        ok: true,
        done: true,
        stage: "delete_groups",
        groups_deleted: emptyIds.length,
        total_assets: state.total_assets ?? 0,
        nextOffset: (typeof opState.cursor === "number" ? opState.cursor : 0) + 1,
      };
    }

    const nextState = { ...state, stage: "delete_groups" as const, last_group_id: ids[ids.length - 1] };
    await saveState(client, nextState);
    logCheckpoint("checkpoint_saved", opState, state, checkpointCursor(state), nextState);
    return {
      ok: true,
      done: false,
      stage: "delete_groups",
      groups_deleted: emptyIds.length,
      nextOffset: (typeof opState.cursor === "number" ? opState.cursor : 0) + 1,
      total_processed: state.total_processed ?? 0,
      total_assets: state.total_assets ?? 0,
    };
  }

  // ── Stage 3: assign assets → groups via DB RPC ────────────────────
  if (state.stage === "rebuild_assets") {
    const started = Date.now();
    let rpcResult: unknown;
    let rpcErr: unknown;
    try {
      const res = await client.rpc("rebuild_style_groups_batch", rebuildRpcArgs(state, rebuildBatch));
      rpcResult = res.data;
      rpcErr = res.error;
    } catch (e) {
      rpcErr = e;
    }
    const elapsedMs = Date.now() - started;

    if (rpcErr) {
      const msg = formatError(rpcErr);
      logCheckpoint("rpc_failed", opState, state);
      logger.error("rebuild-style-groups: RPC batch failed", {
        rpc: "rebuild_style_groups_batch",
        stage: "rebuild_assets",
        cursor: state.last_rebuild_asset_id ?? null,
        batchSize: rebuildBatch,
        elapsedMs,
        error: msg,
      });
      return {
        ok: false,
        done: false,
        error: formatBatchError({
          rpc: "rebuild_style_groups_batch",
          stage: "rebuild_assets",
          cursor: state.last_rebuild_asset_id ?? null,
          batchSize: rebuildBatch,
          elapsedMs,
          rawError: msg,
        }),
        stage: "rebuild_assets",
      };
    }

    const row = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
    if (!row) return { ok: false, done: false, error: "No result from rebuild_style_groups_batch", error_stage: "rebuild_assets" };

    const reachedEnd = row.done ?? true;
    let selectedRows: number;
    try { selectedRows = rebuildProcessedRows(row, state.watermark, rebuildBatch); }
    catch (error) { return { ok: false, done: false, error: formatError(error), error_stage: "rebuild_assets" }; }
    const totalProcessed = (state.total_processed ?? 0) + selectedRows;
    const created = await countCreatedGroups(client, row.groups_created ?? 0, started, state.last_group_created_at);
    state = { ...state, last_group_created_at: created.last };

    const nextState: RebuildState = reachedEnd
      ? { ...state, stage: "finalize_stats", last_stats_group_id: null, total_processed: totalProcessed, stage_started_at: new Date().toISOString() }
      : { ...state, stage: "rebuild_assets", last_rebuild_asset_id: row.next_cursor ?? null, total_processed: totalProcessed };

    await saveState(client, nextState);
    logCheckpoint("checkpoint_saved", opState, state, checkpointCursor(state), nextState);

    return {
      ok: true,
      done: false,
      stage: "rebuild_assets",
      groups_created: row.groups_created ?? 0,
      ...(created.added === undefined ? {} : { groups_added: created.added }),
      assets_assigned: row.assets_assigned ?? 0,
      assets_ungrouped: row.assets_ungrouped ?? 0,
      rows_examined: selectedRows,
      total_processed: totalProcessed,
      total_assets: nextState.total_assets ?? 0,
      nextOffset: (typeof opState.cursor === "number" ? opState.cursor : 0) + 1,
    };
  }

  // ── Stage 4: finalize stats — batched via reconcile_style_group_stats_batch ──
  if (state.stage === "finalize_stats") {
    const sub = state.finalize_sub ?? "counts";
    const cursor = state.last_stats_group_id ?? null;
    const batchSize = sub === "primaries" ? PRIMARIES_BATCH : COUNTS_BATCH;

    const started = Date.now();
    let data: unknown;
    let rpcErr: unknown;
    try {
      const res = await client.rpc("reconcile_style_group_stats_batch", {
        p_cursor: orNull(cursor),
        p_batch_size: batchSize,
        p_sub: sub,
      });
      data = res.data;
      rpcErr = res.error;
    } catch (e) {
      rpcErr = e;
    }
    const elapsedMs = Date.now() - started;
    if (rpcErr) {
      const msg = formatError(rpcErr);
      logCheckpoint("rpc_failed", opState, state, { field: "last_stats_group_id", value: cursor, substage: sub });
      logger.error("rebuild-style-groups: RPC batch failed", {
        rpc: "reconcile_style_group_stats_batch",
        stage: "finalize_stats",
        substage: sub,
        cursor,
        batchSize,
        elapsedMs,
        error: msg,
      });
      return {
        ok: false,
        done: false,
        error: formatBatchError({
          rpc: "reconcile_style_group_stats_batch",
          stage: "finalize_stats",
          substage: sub,
          cursor,
          batchSize,
          elapsedMs,
          rawError: msg,
        }),
        stage: "finalize_stats",
      };
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { ok: false, done: false, error: "No result from reconcile_style_group_stats_batch", error_stage: "finalize_stats" };

    const returnedSub = (row.sub as string) ?? sub;
    const isDone = (row.done as boolean) ?? false;
    const nextCursor = (row.next_cursor as string | null) ?? null;
    const processed = (row.processed as number) ?? 0;
    // Running totals, saved with the cursor so that no page is lost or counted twice.
    const totals = {
      counts_processed: (state.counts_processed ?? 0) + (sub === "counts" ? processed : 0),
      primaries_processed: (state.primaries_processed ?? 0) + (sub === "primaries" ? processed : 0),
    };
    // Every group gets its counts first, so that total is what the covers work towards.
    const finalizeTotal = sub === "primaries" || returnedSub === "counts_done"
      ? { finalize_total_groups: totals.counts_processed }
      : {};

    if (isDone || returnedSub === "complete") {
      const nextState = { ...state, ...totals, stage: "delete_groups" as const, last_group_id: null, stage_started_at: new Date().toISOString() };
      await saveState(client, nextState);
      logCheckpoint("checkpoint_saved", opState, state, checkpointCursor(state), nextState);
      return {
        ok: true,
        done: false,
        stage: "finalize_stats",
        sub: "complete",
        ...totals,
        ...finalizeTotal,
        total_assets: state.total_assets ?? 0,
        nextOffset: (typeof opState.cursor === "number" ? opState.cursor : 0) + 1,
      };
    }

    // counts_done signals: switch to primaries sub-stage
    const nextSub = returnedSub === "counts_done" ? "primaries" : sub;
    const nextStatsCursor: string | null = returnedSub === "counts_done" ? null : nextCursor;

    const nextState: RebuildState = {
      ...state,
      ...totals,
      finalize_sub: nextSub,
      last_stats_group_id: nextStatsCursor,
    };
    await saveState(client, nextState);
    logCheckpoint("checkpoint_saved", opState, state, checkpointCursor(state), nextState);

    return {
      ok: true,
      done: false,
      stage: "finalize_stats",
      sub: returnedSub,
      ...totals,
      ...finalizeTotal,
      total_assets: state.total_assets ?? 0,
      nextOffset: (typeof opState.cursor === "number" ? opState.cursor : 0) + 1,
    };
  }

  return { ok: false, done: false, error: "Unknown rebuild state", error_stage: state.stage };
}

// ── Reconcile stats — batched via reconcile_style_group_stats_batch ──

export async function handleReconcileStyleGroupStats(opState: OpState): Promise<BatchResult> {
  const client = db();

  // Decode sub-stage and UUID cursor from the string cursor (e.g. "counts:uuid" or "primaries:uuid").
  // Initial cursor is numeric 0.
  let sub = "counts";
  let cursor: string | null = null;
  if (typeof opState.cursor === "string" && opState.cursor.includes(":")) {
    const colonIdx = opState.cursor.indexOf(":");
    sub = opState.cursor.slice(0, colonIdx);
    const rest = opState.cursor.slice(colonIdx + 1);
    cursor = rest === "null" || rest === "" ? null : rest;
  }

  // The last page was saved, but the run stopped before it was marked complete.
  if (sub === "complete") return { ok: true, done: true, sub: "complete" };

  const batchSize = sub === "primaries" ? PRIMARIES_BATCH : COUNTS_BATCH;

  const started = Date.now();
  let data: unknown;
  let rpcErr: unknown;
  try {
    const res = await client.rpc("reconcile_style_group_stats_batch", {
      p_cursor: orNull(cursor),
      p_batch_size: batchSize,
      p_sub: sub,
    });
    data = res.data;
    rpcErr = res.error;
  } catch (e) {
    rpcErr = e;
  }
  const elapsedMs = Date.now() - started;
  if (rpcErr) {
    const msg = formatError(rpcErr);
    logger.error("reconcile-style-group-stats: RPC batch failed", {
      rpc: "reconcile_style_group_stats_batch",
      stage: "reconcile_stats",
      substage: sub,
      cursor,
      batchSize,
      elapsedMs,
      error: msg,
    });
    return {
      ok: false,
      done: false,
      error: formatBatchError({
        rpc: "reconcile_style_group_stats_batch",
        stage: "reconcile_stats",
        substage: sub,
        cursor,
        batchSize,
        elapsedMs,
        rawError: msg,
      }),
      error_stage: "reconcile_stats",
    };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ok: false, done: false, error: "No result from reconcile_style_group_stats_batch", error_stage: "reconcile_stats" };

  const returnedSub = (row.sub as string) ?? sub;
  const isDone = (row.done as boolean) ?? false;
  const nextCursor = (row.next_cursor as string | null) ?? null;
  const processed = (row.processed as number) ?? 0;

  // A page counts only for the stage it belongs to.
  const counted = {
    counts_processed: sub === "counts" ? processed : 0,
    primaries_processed: sub === "primaries" ? processed : 0,
  };

  if (isDone || returnedSub === "complete") {
    // Moving the cursor past the last page keeps a resumed run from counting it again.
    return { ok: true, done: true, sub: "complete", ...counted, nextOffset: "complete:null" };
  }

  // counts_done → switch to primaries
  const nextSub = returnedSub === "counts_done" ? "primaries" : sub;
  const nextCursorVal = returnedSub === "counts_done" ? null : nextCursor;
  const nextOffset = `${nextSub}:${nextCursorVal ?? "null"}`;

  return {
    ok: true,
    done: false,
    sub: nextSub,
    ...counted,
    nextOffset,
  };
}

// ── Cleanup mega-group tags — calls the DB function per batch ────────────────

export async function handleCleanupMegaGroupTags(opState: OpState): Promise<BatchResult> {
  const client = db();
  const cursor = typeof opState.cursor === "string" && opState.cursor !== "0" && opState.cursor !== "" ? opState.cursor : null;
  const minGroupSize = (opState.params?.min_group_size as number) || 50;

  const { data: rpcResult, error: rpcErr } = await client.rpc("cleanup_mega_group_tags_batch", {
    p_cursor: orNull(cursor),
    p_batch_size: 5,
    p_min_group_size: minGroupSize,
  });

  if (rpcErr) {
    return { ok: false, done: false, error: formatError(rpcErr) };
  }

  const row = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
  if (!row) return { ok: false, done: false, error: "No result from cleanup_mega_group_tags_batch" };

  return {
    ok: true,
    done: row.done ?? false,
    nextOffset: row.next_cursor ?? null,
    groups_processed: row.groups_processed ?? 0,
    tags_deleted: row.tags_deleted ?? 0,
    characters_deleted: row.characters_deleted ?? 0,
    metadata_cleared: row.metadata_cleared ?? 0,
  };
}
