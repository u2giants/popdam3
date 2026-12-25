/**
 * Named, admin-only counts for the Settings screens that used to send fixed
 * SQL text through run-query. Browsers send no SQL; each count is built with
 * the query client, except the one noted below.
 */

import { err, json } from "../http.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";

const COUNT = { count: "exact", head: true } as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_FORM = /^\d{4}-\d{2}-\d{2}$/;

// Ungrouped files whose path starts with some style group's folder path, the
// same prefix rule the relink job applies. The query client cannot compare two
// columns, so this one constant statement (no request input) goes through the
// internal read-only SQL function, as erp-browse does. Testing every file
// against every folder runs past the 15-second limit, so this sorts files and
// folders together once: a file is covered when an earlier folder's range of
// paths, which ends just after its last possible child, still reaches it.
// The statement must begin with SELECT: the function refuses leading whitespace.
const ORPHANED_SQL = `SELECT count(*) FILTER (WHERE is_asset AND path < covered_to) AS count
  FROM (
    SELECT path, is_asset, max(prefix_end) OVER (ORDER BY path, is_asset ROWS UNBOUNDED PRECEDING) AS covered_to
    FROM (
      SELECT folder_path COLLATE "C" AS path, false AS is_asset, (folder_path || chr(1114111)) COLLATE "C" AS prefix_end
      FROM public.style_groups WHERE folder_path IS NOT NULL
      UNION ALL
      SELECT relative_path COLLATE "C", true, NULL
      FROM public.assets WHERE style_group_id IS NULL AND is_deleted = false
    ) paths
  ) walked`;

type HeadResult = { count: number | null; error: { message: string } | null };

// A failed or count-less query throws; it is never read as 0.
async function headCount(query: PromiseLike<HeadResult>): Promise<number> {
  const res = await query;
  // A count-only request has no reply body, so a timed-out one arrives with a blank message.
  if (res.error) throw new Error(res.error.message || "A count query failed or timed out. Try again.");
  if (typeof res.count !== "number") throw new Error("Count query returned no count");
  return res.count;
}

function failure(e: unknown) {
  return err(e instanceof Error ? e.message : String(e), 500);
}

// ── style-group-health-counts ───────────────────────────────────────

export async function handleStyleGroupHealthCounts() {
  const db = serviceClient();
  const orphanedCount = async () => {
    const { data, error } = await db.rpc("execute_readonly_query", { query_text: ORPHANED_SQL });
    if (error) throw new Error(error.message);
    const value = (data as { count?: unknown }[] | null)?.[0]?.count;
    if (typeof value !== "number") throw new Error("Orphaned count returned no number");
    return value;
  };

  try {
    const [groups, ungrouped, anomalous, orphaned, megaGroups] = await Promise.all([
      headCount(db.from("style_groups").select("id", COUNT)),
      headCount(db.from("assets").select("id", COUNT).is("style_group_id", null).eq("is_deleted", false)),
      headCount(
        db.from("style_groups")
          .select("id, assets!assets_style_group_id_fkey!inner(id)", COUNT)
          .or("asset_count.is.null,asset_count.eq.0")
          .eq("assets.is_deleted", false),
      ),
      orphanedCount(),
      headCount(db.from("style_groups").select("id", COUNT).gte("asset_count", 50)),
    ]);
    return json({ ok: true, groups, ungrouped, anomalous, orphaned, megaGroups });
  } catch (e) {
    return failure(e);
  }
}

// ── render-queue-tab-counts ─────────────────────────────────────────

export async function handleRenderQueueTabCounts() {
  const db = serviceClient();
  const since = new Date(Date.now() - DAY_MS).toISOString();
  try {
    const [pending, completed24h, failed24h, total] = await Promise.all([
      headCount(db.from("render_queue").select("id", COUNT).in("status", ["pending", "claimed"])),
      headCount(db.from("render_queue").select("id", COUNT).eq("status", "completed").gte("completed_at", since)),
      headCount(db.from("render_queue").select("id", COUNT).eq("status", "failed").gte("completed_at", since)),
      headCount(db.from("render_queue").select("id", COUNT)),
    ]);
    return json({ ok: true, pending, completed_24h: completed24h, failed_24h: failed24h, total });
  } catch (e) {
    return failure(e);
  }
}

// ── purge-old-assets-preview ────────────────────────────────────────
// Same conditions as handlePurgeOldAssets (purge-handlers.ts).

export async function handlePurgeOldAssetsPreview(body: Record<string, unknown>) {
  const cutoff = body.cutoff_date;
  if (typeof cutoff !== "string" || !DATE_FORM.test(cutoff) || !isRealDate(cutoff)) {
    return err("cutoff_date must be a date in YYYY-MM-DD form", 400);
  }
  const db = serviceClient();
  try {
    const count = await headCount(
      db.from("assets").select("id", COUNT).eq("is_deleted", false).lt("modified_at", cutoff),
    );
    return json({ ok: true, count });
  } catch (e) {
    return failure(e);
  }
}

// Rejects impossible dates such as 2024-02-30 by round-tripping through UTC.
function isRealDate(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
