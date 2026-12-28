/**
 * Extracted admin-api handlers for metadata reprocessing and SKU backfill.
 */

import { RequestError } from "../request-error.ts";
import { err, json } from "../http.ts";
import { okOrThrow } from "../db-result.ts";
import { type Database, type TypedClient, typedServiceClient as serviceClient } from "../typed-client.ts";
import { divisionName, type ParsedSku, parseSku } from "../sku-parser.ts";
import { keepKnownDivision } from "../style-group-assignment.ts";
import { deriveMetadataFromPath } from "../metadata-derivation.ts";
import { loadAuthoritativeLicensingMaps, resolveAuthoritativeLicensing } from "../licensing-resolution.ts";

// ── Route: reprocess-asset-metadata ─────────────────────────────────

/**
 * Revisit incomplete licensing by id, including files that predate their
 * ColdLion item. Only ColdLion can promote an unlicensed file. Preserve
 * existing licensing details and any concurrent edits.
 */
export const FILL_MISSING_LICENSING_MODE = "fill-missing-licensing";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type AssetRow = Database["public"]["Tables"]["assets"]["Row"];
const LICENSING_COLUMNS = ["licensor_id", "licensor_code", "licensor_name", "property_id", "property_code", "property_name"] as const satisfies ReadonlyArray<
  keyof AssetRow
>;
type LicensingRow = Pick<AssetRow, "id" | "filename" | "file_created_at" | "is_licensed" | typeof LICENSING_COLUMNS[number]>;

export interface FillLicensingDeps {
  parse: typeof parseSku;
  loadMaps: typeof loadAuthoritativeLicensingMaps;
  resolve: typeof resolveAuthoritativeLicensing;
}

export async function fillMissingLicensing(body: Record<string, unknown>, db: TypedClient, deps: FillLicensingDeps = {
  parse: parseSku,
  loadMaps: loadAuthoritativeLicensingMaps,
  resolve: resolveAuthoritativeLicensing,
}): Promise<Record<string, unknown>> {
  const after = typeof body.after_id === "string" && UUID_RE.test(body.after_id) ? body.after_id : null;
  if (body.after_id !== undefined && body.after_id !== null && body.after_id !== 0 && !after) {
    throw new RequestError("after_id must be a UUID");
  }
  const createdAfter = typeof body.created_after === "string" ? body.created_after : null;
  if (createdAfter && Number.isNaN(Date.parse(createdAfter))) throw new RequestError("created_after must be a date");
  const requested = typeof body.batch_size === "number" ? Math.floor(body.batch_size) : 200;
  const batchSize = Math.max(1, Math.min(requested, 200));

  let query = db.from("assets")
    .select(`id, filename, file_created_at, is_licensed, ${LICENSING_COLUMNS.join(", ")}`)
    .eq("is_deleted", false)
    .or("is_licensed.eq.false,licensor_id.is.null,property_id.is.null");
  if (createdAfter) query = query.gte("created_at", createdAfter);
  if (after) query = query.gt("id", after);
  const { data: assets, error } = await query.order("id").limit(batchSize);
  if (error) throw new Error(error.message);
  const rows = (assets ?? []) as unknown as LicensingRow[];
  if (rows.length === 0) return { ok: true, done: true, updated: 0, total: 0, nextOffset: null, unresolved_licensor: 0, unresolved_property: 0 };

  const parsed = await Promise.all(rows.map(async (a) => ({
    asset: a,
    parsed: await deps.parse(String(a.filename), { fileDate: a.file_created_at as string | null }),
  })));
  const maps = await deps.loadMaps(db, parsed.flatMap(({ parsed }) => parsed ? [parsed.sku] : []));

  let updated = 0;
  let unresolvedLicensor = 0;
  let unresolvedProperty = 0;
  for (const { asset, parsed: p } of parsed) {
    const r = await deps.resolve(db, asset.is_licensed === true, p, maps);
    if (asset.is_licensed !== true && r.is_licensed !== true) continue;
    if (asset.licensor_id !== null && asset.licensor_id !== r.licensor_id) continue;
    const updates: Record<string, unknown> = {};
    if (asset.is_licensed !== true) updates.is_licensed = true;
    if (r.unresolved_licensor || !r.licensor_id) {
      unresolvedLicensor++;
    } else {
      if (r.unresolved_property) unresolvedProperty++;
      for (const col of LICENSING_COLUMNS) {
        const next = r[col];
        if (asset[col] === null && next !== null && next !== undefined) updates[col] = next;
      }
    }
    if (Object.keys(updates).length === 0) continue;
    // A property must still belong to the same licensor when we write.
    let guarded = db.from("assets").update(updates).eq("id", asset.id)
      .is("is_licensed", asset.is_licensed);
    guarded = asset.licensor_id === null ? guarded.is("licensor_id", null) : guarded.eq("licensor_id", asset.licensor_id);
    for (const col of LICENSING_COLUMNS) if (col !== "licensor_id" && col in updates) guarded = guarded.is(col, null);
    const { data: written, error: updateErr } = await guarded.select("id");
    // A failed row must fail the batch so the worker retries it, never skip it.
    if (updateErr) throw new Error(`asset ${asset.id}: ${updateErr.message}`);
    if (Array.isArray(written) && written.length > 0) updated++;
  }

  const done = rows.length < batchSize;
  return {
    ok: true,
    done,
    updated,
    total: rows.length,
    unresolved_licensor: unresolvedLicensor,
    unresolved_property: unresolvedProperty,
    nextOffset: done ? null : String(rows[rows.length - 1].id),
  };
}

/**
 * Files keep the division and licensing they were given when they were read. ColdLion
 * corrects items later, so compare every file that has an item number with its item and
 * write what differs (popcre/shared-db#8411). A blank or doubtful ColdLion answer never
 * replaces a value, and an item listed more than once in ColdLion is left alone. An item
 * that is not current (plm.item_not_current, popcre/shared-db#7835) counts as not listed.
 * When the latest submission PDFs all name another Property that has a code, licensing is
 * held until licensing decides: such a PDF neither overrides ColdLion nor proves it wrong
 * (owner ruling 6.50). The nightly rebuild of Style Groups in shared-db uses the same test.
 */
export const FOLLOW_COLDLION_MODE = "follow-coldlion";
/**
 * `{ on, leave_alone: { <item number>: { division?: <reason>, licensing?: <reason> } } }`: only the
 * named part of an item is held. `on` adds the division; licensing always follows. The
 * shared-db rebuild holds the same parts.
 */
const FOLLOW_SETTING = "FILES_FOLLOW_COLDLION";
const FOLLOW_PAGE = 500;
/** A new licensor or property also rebuilds the file's search record; 20 at once ran out of time on December 25, 2026. */
const LICENSING_CHUNK = 10;
const FOLLOW_COLUMNS = ["division_code", "licensor_id", "property_id"] as const;
type LeaveAlone = Record<string, string | { division?: string; licensing?: string }>;
type FollowRow = Pick<AssetRow, "id" | "sku" | typeof FOLLOW_COLUMNS[number]> & {
  cl_division: string;
  submission_differs: boolean;
  file_sku?: string | null;
  fallback_group_id?: string | null;
};

/**
 * Groups with files, none of whose own files names a Licensor or Property. The rebuild
 * takes both from the files, so it neither corrects such a group nor undoes a correction.
 * "Own" is the rebuild's test: a file named for another item does not count.
 */
const UNLED_GROUPS = `SELECT g.id, g.sku, g.division_code, g.licensor_id, g.property_id FROM public.style_groups g
      WHERE EXISTS (SELECT 1 FROM public.assets a WHERE a.style_group_id = g.id AND a.is_deleted = false)
        AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.style_group_id = g.id AND a.is_deleted = false
          AND (a.licensor_id IS NOT NULL OR a.property_id IS NOT NULL)
          AND coalesce(starts_with(upper(nullif(a.sku, '')), upper(g.sku)) OR starts_with(upper(g.sku), upper(nullif(a.sku, ''))), true))`;

export function followColdLionSql(after: string | null, table: "assets" | "style_groups" = "assets", division = false): string {
  if (after !== null && !UUID_RE.test(after)) throw new RequestError("after_id must be a UUID");
  // The rebuild also takes licensing from unnumbered files. Correct existing
  // values through their group, without giving those files an item or division.
  const files = `SELECT a.id, coalesce(nullif(a.sku, ''), sg.sku) AS sku, a.sku AS file_sku,
        sg.id AS fallback_group_id, a.division_code, a.licensor_id, a.property_id
      FROM public.assets a LEFT JOIN public.style_groups sg ON nullif(a.sku, '') IS NULL AND sg.id = a.style_group_id
      WHERE a.is_deleted = false AND (nullif(a.sku, '') IS NOT NULL
        OR (sg.sku IS NOT NULL AND (a.licensor_id IS NOT NULL OR a.property_id IS NOT NULL)))
        ${after ? `AND a.id > '${after}'` : ""}
      ORDER BY a.id LIMIT ${FOLLOW_PAGE}`;
  return `WITH page AS MATERIALIZED (
      ${table === "assets" ? files : UNLED_GROUPS}
    ), item AS MATERIALIZED (
      SELECT i.style_number, min(i.division_code) AS division_code, min(i.licensor_code) AS licensor_code, min(i.property_code) AS property_code
      FROM api.plm_item_list i WHERE i.style_number = ANY (ARRAY(SELECT DISTINCT sku FROM page)) AND i.is_current IS NOT FALSE
      GROUP BY i.style_number HAVING count(*) = 1
    ), submitted AS (
      SELECT style_code, min(properties[1]) AS property_name FROM (
        SELECT s.style_code, s.properties, rank() OVER (PARTITION BY s.style_code ORDER BY s.submission_year DESC) AS age
        FROM plm.licensor_submission_pdf s
        JOIN plm.licensor_submission_pdf_capture c ON c.id = s.capture_id AND c.status = 'complete'
        WHERE s.style_code = ANY (ARRAY(SELECT style_number FROM item)) AND s.submission_year IS NOT NULL AND cardinality(s.properties) > 0
      ) latest
      WHERE age = 1 GROUP BY style_code
      HAVING count(DISTINCT lower(properties[1])) = 1 AND max(cardinality(properties)) = 1
    ), answer AS (
      SELECT item.style_number, item.division_code, l.id AS licensor_id, pr.id AS property_id,
        EXISTS (SELECT 1 FROM submitted JOIN core.property sp ON sp.licensor_id = l.id AND lower(sp.name) = lower(submitted.property_name)
          WHERE submitted.style_code = item.style_number AND sp.code IS NOT NULL AND sp.status <> 'inactive'
            AND lower(sp.name) <> lower(pr.name)) AS submission_differs
      FROM item
      LEFT JOIN core.licensor l ON l.code = item.licensor_code
      LEFT JOIN core.property pr ON pr.licensor_id = l.id AND pr.code = item.property_code
      WHERE item.division_code <> ''
    ), differs AS (
      SELECT p.*, a.division_code AS cl_division, a.submission_differs FROM page p
      JOIN answer a ON a.style_number = p.sku
      WHERE ${division ? "p.division_code IS DISTINCT FROM a.division_code" : "false"}
        OR (a.division_code IN ('CW001', 'SP001') AND a.property_id IS NOT NULL AND NOT a.submission_differs
          AND (p.property_id IS DISTINCT FROM a.property_id OR p.licensor_id IS DISTINCT FROM a.licensor_id))
    )
    SELECT (SELECT count(*) FROM page)::int AS checked, (SELECT id FROM page ORDER BY id DESC LIMIT 1) AS last_id,
      coalesce((SELECT jsonb_agg(to_jsonb(differs) ORDER BY differs.id) FROM differs), '[]'::jsonb) AS files`;
}

export async function followColdLion(body: Record<string, unknown>, db: TypedClient, deps: Pick<FillLicensingDeps, "loadMaps" | "resolve"> = {
  loadMaps: loadAuthoritativeLicensingMaps,
  resolve: resolveAuthoritativeLicensing,
}): Promise<Record<string, unknown>> {
  const after = typeof body.after_id === "string" ? body.after_id : null;
  const setting = await db.from("admin_config").select("value").eq("key", FOLLOW_SETTING).maybeSingle();
  if (setting.error) throw new Error(`ColdLion comparison setting: ${setting.error.message}`);
  const saved = setting.data?.value as { on?: boolean; leave_alone?: LeaveAlone } | null;
  const leaveAlone = saved?.leave_alone;
  if (!leaveAlone) throw new Error(`${FOLLOW_SETTING} has no leave_alone list`);

  const page = await followPage("assets", after, leaveAlone, saved?.on === true, db, deps);
  const done = page.checked < FOLLOW_PAGE;
  // Last, because files corrected in this run may now decide their group.
  const groups = done ? (await followPage("style_groups", null, leaveAlone, false, db, deps)).updated : 0;
  return { ok: true, done, total: page.checked, updated: page.updated + groups, nextOffset: done ? null : page.last_id };
}

async function followPage(
  table: "assets" | "style_groups",
  after: string | null,
  leaveAlone: LeaveAlone,
  division: boolean,
  db: TypedClient,
  deps: Pick<FillLicensingDeps, "loadMaps" | "resolve">,
): Promise<{ checked: number; last_id: string | null; updated: number }> {
  const { data, error } = await db.rpc("execute_readonly_query", { query_text: followColdLionSql(after, table, division) });
  if (error) throw new Error(`ColdLion comparison failed: ${error.message}`);
  const page = (data as unknown as Array<{ checked: number; last_id: string | null; files: FollowRow[] }>)?.[0];
  if (!page) throw new Error("ColdLion comparison returned nothing");

  // Files of one item that hold the same values now need the same change: one write each.
  const same = new Map<string, FollowRow[]>();
  for (const file of page.files) {
    const key = JSON.stringify([file.sku, file.file_sku, file.fallback_group_id, ...FOLLOW_COLUMNS.map((column) => file[column])]);
    same.set(key, [...(same.get(key) ?? []), file]);
  }
  const maps = same.size > 0 ? await deps.loadMaps(db, [...new Set(page.files.map((file) => file.sku as string))]) : undefined;

  let updated = 0;
  for (const files of same.values()) {
    const now = files[0];
    const held = leaveAlone[now.sku as string] ?? {};
    // Older entries stored a single reason for holding the whole item.
    if (typeof held === "string") continue;
    const updates: Record<string, unknown> = {};
    if (division && !now.fallback_group_id && !held.division && now.division_code !== now.cl_division) {
      updates.division_code = now.cl_division;
      updates.division_name = divisionName(now.cl_division);
    }
    const answer = await deps.resolve(db, true, { sku: now.sku, division_code: now.cl_division } as ParsedSku, maps);
    if (
      !held.licensing && !now.submission_differs && answer.is_licensed === true && answer.licensor_id && answer.property_id &&
      (answer.licensor_id !== now.licensor_id || answer.property_id !== now.property_id)
    ) {
      updates.is_licensed = true;
      for (const column of LICENSING_COLUMNS) updates[column] = answer[column];
    }
    if (Object.keys(updates).length === 0) continue;
    // Skip a file that something else changed since it was read.
    const size = "property_id" in updates ? LICENSING_CHUNK : files.length;
    for (let i = 0; i < files.length; i += size) {
      let guarded = db.from(table as "assets").update(updates).in("id", files.slice(i, i + size).map((file) => file.id));
      if (now.fallback_group_id) {
        guarded = guarded.eq("style_group_id", now.fallback_group_id);
        guarded = now.file_sku === null ? guarded.is("sku", null) : guarded.eq("sku", "");
      } else {
        guarded = guarded.eq("sku", now.sku as string);
      }
      for (const column of FOLLOW_COLUMNS) guarded = now[column] === null ? guarded.is(column, null) : guarded.eq(column, now[column] as string);
      const { data: written, error: updateErr } = await guarded.select("id");
      if (updateErr) throw new Error(`${table} of item ${now.sku}: ${updateErr.message}`);
      updated += written?.length ?? 0;
    }
  }

  return { checked: page.checked, last_id: page.last_id, updated };
}

export async function handleReprocessAssetMetadata(body: Record<string, unknown>) {
  if (body.mode === FILL_MISSING_LICENSING_MODE) return json(await fillMissingLicensing(body, serviceClient()));
  if (body.mode === FOLLOW_COLDLION_MODE) return json(await followColdLion(body, serviceClient()));
  // Fail closed: an unknown mode must never fall through to the full rewrite.
  if (body.mode !== undefined && body.mode !== null) return err(`Unknown reprocess mode: ${String(body.mode)}`, 400);
  const offset = typeof body.offset === "number" ? body.offset : 0;
  // Keep one edge invocation below the authenticated database ceiling. The
  // persistent worker supplies 25; direct/older callers retain the old 200.
  const requestedBatchSize = typeof body.batch_size === "number" ? Math.floor(body.batch_size) : 200;
  const BATCH_SIZE = Math.max(1, Math.min(requestedBatchSize, 200));
  const db = serviceClient();

  // Fetch grand total once at the start of the operation (offset 0 only)
  let grandTotal: number | null = null;
  if (offset === 0) {
    try {
      // db-error-ok: the total is only shown as progress, and null means unknown.
      const { count } = await db
        .from("assets")
        .select("id", { count: "exact", head: true })
        .eq("is_deleted", false);
      grandTotal = count ?? null;
    } catch {
      // Non-fatal
    }
  }

  const { data: assets, error: fetchErr } = await db
    .from("assets")
    .select("id, relative_path, filename, is_licensed, workflow_status, licensor_id, property_id, sku, file_created_at")
    .eq("is_deleted", false)
    .range(offset, offset + BATCH_SIZE - 1)
    // UUID order uses the primary-key index. created_at had no usable index and
    // timed out even for a one-row authenticated batch.
    .order("id");

  if (fetchErr) return err(fetchErr.message, 500);
  if (!assets || assets.length === 0) {
    return json({ ok: true, done: true, updated: 0, total: 0, nextOffset: null });
  }

  const parsedAssets = await Promise.all(assets.map(async (asset) => ({ asset, parsed: await parseSku(asset.filename, { fileDate: asset.file_created_at }) })));
  let licensingMaps;
  try {
    licensingMaps = await loadAuthoritativeLicensingMaps(
      db,
      parsedAssets.flatMap(({ parsed }) => parsed ? [parsed.sku] : []),
    );
  } catch (error) {
    return err(error instanceof Error ? error.message : "Could not load authoritative licensing taxonomy", 500);
  }

  let updated = 0;
  let unresolvedLicensor = 0;
  let unresolvedProperty = 0;

  for (const { asset, parsed } of parsedAssets) {
    const updates: Record<string, unknown> = {};

    // Re-derive path-based metadata
    const derived = await deriveMetadataFromPath(asset.relative_path, db);

    if (asset.workflow_status !== derived.workflow_status) {
      updates.workflow_status = derived.workflow_status;
    }
    // Re-derive SKU metadata from filename. ERP decides is_licensed whenever it
    // knows the item; the folder flag applies only when it does not (#596).
    const licensing = await resolveAuthoritativeLicensing(db, derived.is_licensed, parsed, licensingMaps);
    const isLicensed = licensing.is_licensed ?? derived.is_licensed;
    if (asset.is_licensed !== isLicensed) updates.is_licensed = isLicensed;
    if (asset.licensor_id !== licensing.licensor_id) updates.licensor_id = licensing.licensor_id;
    if (asset.property_id !== licensing.property_id) updates.property_id = licensing.property_id;
    if (licensing.unresolved_licensor) unresolvedLicensor++;
    if (licensing.unresolved_property) unresolvedProperty++;
    if (parsed) {
      const skuFields: Record<string, string | null> = {
        sku: parsed.sku,
        mg01_code: parsed.mg01_code,
        mg01_name: parsed.mg01_name,
        mg02_code: parsed.mg02_code,
        mg02_name: parsed.mg02_name,
        mg03_code: parsed.mg03_code,
        mg03_name: parsed.mg03_name,
        size_code: parsed.size_code,
        size_name: parsed.size_name,
        licensor_code: licensing.licensor_code,
        licensor_name: licensing.licensor_name,
        property_code: licensing.property_code,
        property_name: licensing.property_name,
        sku_sequence: parsed.sku_sequence,
        division_code: parsed.division_code,
        division_name: parsed.division_name,
      };
      keepKnownDivision(skuFields, asset);
      for (const [k, v] of Object.entries(skuFields)) {
        const current = (asset as Record<string, unknown>)[k];
        if (current !== v) {
          updates[k] = v;
        }
      }
    }

    if (Object.keys(updates).length > 0) {
      const { error: updateErr } = await db
        .from("assets")
        .update(updates)
        .eq("id", asset.id);
      if (!updateErr) updated++;
    }
  }

  const done = assets.length < BATCH_SIZE;
  return json({
    ok: true,
    done,
    updated,
    total: assets.length,
    grand_total: grandTotal,
    assets_checked: offset + assets.length,
    unresolved_licensor: unresolvedLicensor,
    unresolved_property: unresolvedProperty,
    nextOffset: done ? null : offset + BATCH_SIZE,
  });
}

// ── Route: backfill-sku-names ──────────────────────────────────────

export async function handleBackfillSkuNames() {
  const db = serviceClient();
  const BATCH = 500;
  let updated = 0;
  let groupsUpdated = 0;
  let offset = 0;
  const MAX = 10000;

  while (offset < MAX) {
    const { data: assets, error } = await db
      .from("assets")
      .select("id, filename, licensor_code, licensor_name, property_code, property_name, style_group_id")
      .eq("is_deleted", false)
      .not("sku", "is", null)
      .not("licensor_code", "is", null)
      .order("id")
      .range(offset, offset + BATCH - 1);

    if (error) return err(error.message, 500);
    if (!assets || assets.length === 0) break;
    offset += assets.length;

    const needsBackfill = assets.filter((a: any) => (a.licensor_name === a.licensor_code) || (a.property_name === a.property_code));

    for (const asset of needsBackfill) {
      const parsed = await parseSku(asset.filename);
      if (!parsed) continue;

      const updates: Record<string, unknown> = {};
      if (parsed.licensor_name && asset.licensor_name === asset.licensor_code) {
        updates.licensor_name = parsed.licensor_name;
      }
      if (parsed.property_name && asset.property_name === asset.property_code) {
        updates.property_name = parsed.property_name;
      }

      if (Object.keys(updates).length > 0) {
        // Correcting the file removes it from needsBackfill on retry.
        if (asset.style_group_id) {
          okOrThrow(await db.from("style_groups").update(updates).eq("id", asset.style_group_id), "the group");
          groupsUpdated++;
        }
        okOrThrow(await db.from("assets").update(updates).eq("id", asset.id), "the file");
        updated++;
      }
    }
  }

  return json({ ok: true, assets_updated: updated, groups_updated: groupsUpdated, assets_checked: offset });
}
