/**
 * Small changes to the shared record of bulk jobs, and the character counts.
 */
import { rebuildCharacterStats } from "../character-stats.ts";
import type { Json } from "../db-values.ts";
import { err, json } from "../http.ts";
import { findRunningConflict } from "../operation-constants.ts";
import { serviceClient } from "../service-client.ts";
import { readConfig } from "./stored-config.ts";

// ── Route: update-bulk-op (atomic single-op update via RPC) ─────────

export async function handleUpdateBulkOp(body: Record<string, unknown>) {
  const opKey = body.op_key;
  const opState = body.op_state;
  if (typeof opKey !== "string" || !opKey) return err("op_key is required");
  if (!opState || typeof opState !== "object") return err("op_state is required");

  const guarded = "only_if_run_id" in body || "only_if_state_revision" in body;
  const onlyIfStatus = typeof body.only_if_status === "string" ? body.only_if_status : null;
  const revision = guarded ? body.only_if_state_revision : body.expected_revision;
  const expectedRevision = typeof revision === "number" ? revision : null;
  const runId = body.only_if_run_id;
  if (
    guarded && (opKey !== "tag-popsg-files" ||
      (onlyIfStatus !== "running" && onlyIfStatus !== "interrupted") ||
      typeof runId !== "string" || !runId.trim() ||
      expectedRevision === null || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
      ("expected_revision" in body && body.expected_revision !== expectedRevision))
  ) {
    return err("Invalid protected bulk operation conditions", 400);
  }

  const db = serviceClient();

  // Guard: a job may not start beside one it conflicts with. It may be queued: the worker
  // starts a queued job only after the conflicting one has ended.
  const newStatus = (opState as Record<string, unknown>).status;
  if (newStatus === "running" || newStatus === "queued") {
    const allOps = (await readConfig(db, "BULK_OPERATIONS") as Record<string, { status: string }> | null) ?? {};
    const conflictingOp = findRunningConflict(opKey, allOps);
    if (conflictingOp && newStatus === "running") {
      return err(
        `Cannot start '${opKey}': '${conflictingOp}' is currently running and writes to the same tables. Stop it first or wait for it to complete.`,
        409,
      );
    }
  }

  const args = {
    p_op_key: opKey,
    p_op_state: opState as Json,
    // These two may be null; the generated type only knows "left out".
    p_only_if_status: onlyIfStatus as string,
    p_expected_revision: expectedRevision as number,
  };
  const { data, error } = guarded
    ? await db.rpc("update_popsg_tag_run", { ...args, p_expected_run_id: runId as string })
    : await db.rpc("update_bulk_operation", args);

  if (error) return err(`update_bulk_operation failed: ${error.message}`, 500);
  if (
    data && typeof data === "object" && !Array.isArray(data) &&
    "ok" in data && (data as Record<string, unknown>).ok === false
  ) {
    const reason = String((data as Record<string, unknown>).reason ?? "protected operation changed");
    return err(`Operation update refused: ${reason}`, 409);
  }
  return json({ ok: true, operations: data });
}

// ── Route: rebuild-character-stats ──────────────────────────────────

export async function handleRebuildCharacterStats(body: Record<string, unknown>) {
  const threshold = typeof body.threshold === "number" ? body.threshold : 3;
  let stats: { total: number; priorityCount: number };
  try {
    stats = await rebuildCharacterStats(serviceClient(), threshold);
  } catch (error) {
    return err(error instanceof Error ? error.message : String(error), 500);
  }
  const { total, priorityCount } = stats;

  return json({
    ok: true,
    total_characters_with_assets: total,
    priority_characters: priorityCount,
    threshold,
    message: `${priorityCount} priority characters (appearing in ${threshold}+ assets) out of ${total} characters with any asset links`,
  });
}
