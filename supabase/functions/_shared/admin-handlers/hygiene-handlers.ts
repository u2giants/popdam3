/**
 * Extracted admin-api handlers for file hygiene scanning and management.
 */

import { enqueue } from "../agent-requests.ts";
import { err, json } from "../http.ts";
import { countOrThrow, okOrThrow, rowOrThrow } from "../db-result.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";

// ── list-hygiene-findings ───────────────────────────────────────────

export async function handleListHygieneFindings(body: Record<string, unknown>) {
  const db = serviceClient();
  const status = body.status as string | undefined;
  const checkType = body.check_type as string | undefined;
  const limit = typeof body.limit === "number" ? body.limit : 500;

  let query = db.from("hygiene_findings").select("*").order("found_at", { ascending: false }).limit(limit);

  if (status) query = query.eq("status", status);
  if (checkType) query = query.eq("check_type", checkType);

  const { data, error } = await query;
  if (error) return err(error.message, 500);

  // Summary counts
  const [openRes, dismissedRes, resolvedRes] = await Promise.all([
    db.from("hygiene_findings").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("hygiene_findings").select("id", { count: "exact", head: true }).eq("status", "dismissed"),
    db.from("hygiene_findings").select("id", { count: "exact", head: true }).eq("status", "resolved"),
  ]);
  const open = countOrThrow(openRes, "the number of findings");
  const dismissed = countOrThrow(dismissedRes, "the number of findings");
  const resolved = countOrThrow(resolvedRes, "the number of findings");
  const summaryData = { open, dismissed, resolved, total: open + dismissed + resolved };

  return json({ ok: true, findings: data || [], summary: summaryData || {} });
}

// ── update-hygiene-findings ─────────────────────────────────────────

export async function handleUpdateHygieneFindings(body: Record<string, unknown>, userId: string) {
  const ids = body.ids as string[];
  const status = body.status as string;

  if (!Array.isArray(ids) || ids.length === 0) return err("ids array required");
  if (!["open", "dismissed", "resolved"].includes(status)) return err("status must be open, dismissed, or resolved");

  const db = serviceClient();
  const { error } = await db.from("hygiene_findings")
    .update({
      status,
      reviewed_by: userId,
      reviewed_at: new Date().toISOString(),
    })
    .in("id", ids);

  if (error) return err(error.message, 500);
  return json({ ok: true, updated: ids.length });
}

// ── trigger-hygiene-scan ────────────────────────────────────────────

export async function handleTriggerHygieneScan(body: Record<string, unknown>, userId: string) {
  const { id } = await enqueue(serviceClient(), "HYGIENE_SCAN", {
    check_types: (body.check_types as string[]) || ["ai_embedded_raster"],
    requested_by: userId,
    requested_at: new Date().toISOString(),
  });
  return json({ ok: true, request_id: id });
}
