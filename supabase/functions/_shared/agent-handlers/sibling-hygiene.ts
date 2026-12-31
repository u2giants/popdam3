/**
 * Two scans of the bridge agent: images next to a file, and file hygiene.
 */
import { claimFor, finish, heldBy, progress } from "../agent-requests.ts";
import { err, json } from "../http.ts";
import { isExcludedRelativePath } from "../path-filters.ts";
import { serviceClient } from "../service-client.ts";
import type { Json } from "../typed-client.ts";
import { optionalString, requireString } from "../validators.ts";

const HYGIENE_CHUNK_SIZE = 100;

// ── Route: claim-sibling-scan ────────────────────────────────────────

export async function handleClaimSiblingScan(agentId: string) {
  const [request] = await claimFor(serviceClient(), { id: agentId }, ["SIBLING_SCAN"]);
  if (!request) return json({ ok: true, request: null });
  const { folder_path, extensions } = request.payload;
  return json({ ok: true, request: { request_id: request.id, folder_path, extensions } });
}

// ── Route: complete-sibling-scan ────────────────────────────────────
// Bridge Agent reports completion or failure of a sibling scan.

export async function handleCompleteSiblingScan(body: Record<string, unknown>, agentId: string) {
  const id = requireString(body, "request_id");
  const outcome = requireString(body, "status") === "completed"
    ? { result: { images: body.images ?? [] } }
    : { error: optionalString(body, "error_message") ?? "Scan failed" };
  const { state } = await finish(serviceClient(), { id }, { id: agentId }, outcome);
  return state === "refused" ? err("Request not found", 404) : json({ ok: true });
}

// ── Route: report-hygiene-findings ──────────────────────────────────

export async function handleReportHygieneFindings(body: Record<string, unknown>, agentId: string) {
  const findings = body.findings as Array<Record<string, unknown>>;
  const sessionId = optionalString(body, "session_id");
  const done = body.done === true;
  const scanError = optionalString(body, "error");

  // Accept progress counters from agent
  const progressCounters = body.progress as Record<string, unknown> | undefined;

  if (!Array.isArray(findings)) return err("findings must be an array");

  const db = serviceClient();

  // Upsert findings in batches
  const CHUNK = 100;
  let inserted = 0;
  for (let i = 0; i < findings.length; i += CHUNK) {
    const chunk = findings.slice(i, i + CHUNK);
    const rows = chunk
      .filter((f) => !isExcludedRelativePath(f.relative_path as string))
      .map((f) => ({
        asset_id: (f.asset_id as string) || null,
        relative_path: f.relative_path as string,
        filename: f.filename as string,
        check_type: f.check_type as string,
        severity: (f.severity as string) || "warning",
        status: "open",
        details: (f.details || {}) as NonNullable<Json>,
        scan_session_id: sessionId,
        found_by_agent: (f.found_by_agent as string) || null,
      }));

    if (rows.length === 0) continue;

    // The unique index on (relative_path, check_type) is PARTIAL (status !=
    // 'resolved'), and PostgREST upsert cannot name a partial index, so a
    // plain upsert always fails with 42P10. Match open rows ourselves: update
    // the ones that already exist, insert the rest, and surface any error
    // instead of reporting a successful scan with nothing stored.
    const { data: existing, error: existingErr } = await db.from("hygiene_findings")
      .select("id, relative_path, check_type")
      .in("relative_path", rows.map((r) => r.relative_path))
      .neq("status", "resolved");
    if (existingErr) return err(`hygiene lookup failed: ${existingErr.message}`, 500);
    const existingIds = new Map<string, string>();
    for (const row of existing ?? []) existingIds.set(`${row.relative_path}\u0000${row.check_type}`, row.id);

    const toInsert: typeof rows = [];
    for (const row of rows) {
      const id = existingIds.get(`${row.relative_path}\u0000${row.check_type}`);
      if (!id) {
        toInsert.push(row);
        continue;
      }
      const { error } = await db.from("hygiene_findings").update({
        asset_id: row.asset_id,
        filename: row.filename,
        severity: row.severity,
        details: row.details,
        scan_session_id: row.scan_session_id,
        found_by_agent: row.found_by_agent,
      }).eq("id", id);
      if (error) return err(`hygiene update failed: ${error.message}`, 500);
      inserted++;
    }
    if (toInsert.length > 0) {
      const { error } = await db.from("hygiene_findings").insert(toInsert);
      if (error) return err(`hygiene insert failed: ${error.message}`, 500);
      inserted += toInsert.length;
    }
  }

  // An agent that no longer holds its request is told to stop. A failed read must stop
  // here too, or a cancelled scan would run on.
  const held = await heldBy(db, { id: agentId }, "HYGIENE_SCAN");
  const request = held?.id === sessionId ? held : null;
  if (request) {
    const found = inserted + (Number(request.progress?.findings_so_far) || 0);
    const figures = { findings_so_far: found, progress: progressCounters ?? {} };
    if (!done) await progress(db, request, { id: agentId }, figures);
    else {
      if (scanError) await progress(db, request, { id: agentId }, figures);
      await finish(db, request, { id: agentId }, scanError ? { error: scanError } : { result: { ...figures, total_findings: found } });
    }
  }

  return json({ ok: true, inserted, cancelled: !request });
}
