/**
 * Compare filed products with the ColdLion copy again, so a licensing change made
 * in ColdLion reaches PopDAM without a file being touched (popdam3#2581).
 *
 * The product is written first, then its own files. The files must follow: the
 * nightly regrouping copies licensing from a product's files back to the product.
 * If a file write fails, that regrouping makes the product differ again and the
 * next pass repeats both writes.
 *
 * Only a full ColdLion answer (licensor and property) is written. A missing or
 * partial answer never blanks a product. Corrected products (#2175) come back from
 * the resolver with their own values, so they never differ.
 *
 * Two kinds of product are left alone (popcre/shared-db#8411): items on the leave-alone
 * list, and items whose newest submission PDFs all name one other Property. Such a PDF
 * does not prove ColdLion wrong; the item is held until licensing decides (ruling 6.50).
 */
import type { Database, TypedClient } from "../typed-client.ts";
import type { ParsedSku } from "../sku-parser.ts";
import { type LicensingResolution, loadAuthoritativeLicensingMaps, resolveAuthoritativeLicensing } from "../licensing-resolution.ts";

export const FOLLOW_COLDLION_MODE = "follow-coldlion";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 100;
/** `{ on, leave_alone: { <item number>: <reason> } }`. Without the list nothing is compared. */
const FOLLOW_SETTING = "FILES_FOLLOW_COLDLION";
/** Each file write also rebuilds its search record; 20 at once ran into the 8-second limit on December 25, 2026. */
const FILE_CHUNK = 10;

type GroupRow = Pick<Database["public"]["Tables"]["style_groups"]["Row"], "id" | "sku" | "division_code" | "is_licensed" | "licensor_id" | "property_id">;

async function leaveAloneList(db: TypedClient): Promise<Record<string, string>> {
  const { data, error } = await db.from("admin_config").select("value").eq("key", FOLLOW_SETTING).maybeSingle();
  if (error) throw new Error(`${FOLLOW_SETTING}: ${error.message}`);
  const list = (data?.value as { leave_alone?: Record<string, string> } | null)?.leave_alone;
  if (!list) throw new Error(`${FOLLOW_SETTING} has no leave_alone list`);
  return list;
}

/** Licensor and Property that an item's newest submissions agree on, where ColdLion has a code for it. */
export function submittedPropertiesSql(skus: string[]): string {
  return `SELECT s.style_code, p.licensor_id, lower(s.name) AS property_name
    FROM (
      SELECT style_code, min(properties[1]) AS name
      FROM (
        SELECT s.style_code, s.properties, rank() OVER (PARTITION BY s.style_code ORDER BY s.submission_year DESC) AS age
        FROM plm.licensor_submission_pdf s
        JOIN plm.licensor_submission_pdf_capture c ON c.id = s.capture_id AND c.status = 'complete'
        WHERE s.style_code IN (${skus.map((sku) => `'${sku.replaceAll("'", "''")}'`).join(", ")})
          AND s.submission_year IS NOT NULL AND cardinality(s.properties) > 0
      ) latest
      WHERE age = 1 GROUP BY style_code
      HAVING count(DISTINCT lower(properties[1])) = 1 AND max(cardinality(properties)) = 1
    ) s
    JOIN core.property p ON lower(p.name) = lower(s.name) AND p.code IS NOT NULL AND p.status <> 'inactive'`;
}

async function submittedProperties(db: TypedClient, skus: string[]): Promise<Map<string, string>> {
  if (skus.length === 0) return new Map();
  const { data, error } = await db.rpc("execute_readonly_query", { query_text: submittedPropertiesSql(skus) });
  if (error) throw new Error(`submissions: ${error.message}`);
  const rows = (data ?? []) as unknown as Array<{ style_code: string; licensor_id: string; property_name: string }>;
  return new Map(rows.map((row) => [`${row.style_code}|${row.licensor_id}`, row.property_name]));
}

export interface FollowColdlionDeps {
  loadMaps: typeof loadAuthoritativeLicensingMaps;
  resolve: typeof resolveAuthoritativeLicensing;
}

export async function followColdlionLicensing(body: Record<string, unknown>, db: TypedClient, deps: FollowColdlionDeps = {
  loadMaps: loadAuthoritativeLicensingMaps,
  resolve: resolveAuthoritativeLicensing,
}): Promise<Record<string, unknown>> {
  const after = typeof body.after_id === "string" && UUID_RE.test(body.after_id) ? body.after_id : null;
  if (body.after_id !== undefined && body.after_id !== null && !after) throw new Error("after_id must be a UUID");

  let query = db.from("style_groups").select("id, sku, division_code, is_licensed, licensor_id, property_id");
  if (after) query = query.gt("id", after);
  const { data, error } = await query.order("id").limit(PAGE);
  if (error) throw new Error(error.message);
  const groups: GroupRow[] = data ?? [];
  const leaveAlone = await leaveAloneList(db);
  const maps = groups.length ? await deps.loadMaps(db, groups.map((group) => group.sku)) : undefined;

  const differing: Array<{ group: GroupRow; answer: LicensingResolution }> = [];
  for (const group of groups) {
    if (group.sku in leaveAlone) continue;
    // The resolver reads only the style number and division.
    const item = { sku: group.sku, division_code: group.division_code } as ParsedSku;
    const answer = await deps.resolve(db, group.is_licensed === true, item, maps);
    if (answer.is_licensed !== true || !answer.licensor_id || !answer.property_id) continue;
    if (group.licensor_id === answer.licensor_id && group.property_id === answer.property_id) continue;
    differing.push({ group, answer });
  }

  const submitted = await submittedProperties(db, differing.map(({ group }) => group.sku));
  let updated = 0;
  let filesUpdated = 0;
  for (const { group, answer } of differing) {
    const newest = submitted.get(`${group.sku}|${answer.licensor_id}`);
    if (newest !== undefined && newest !== answer.property_name?.toLowerCase()) continue;
    if (!await writeProduct(db, group, answer)) continue;
    updated++;
    filesUpdated += await writeFiles(db, group, answer);
  }

  const done = groups.length < PAGE;
  return { ok: true, done, total: groups.length, updated, files_updated: filesUpdated, nextOffset: done ? null : groups[groups.length - 1].id };
}

const licensingValues = (answer: LicensingResolution) => ({
  is_licensed: true,
  licensor_id: answer.licensor_id,
  licensor_code: answer.licensor_code,
  licensor_name: answer.licensor_name,
  property_id: answer.property_id,
  property_code: answer.property_code,
  property_name: answer.property_name,
});

/** False when someone else changed the product since it was read. */
async function writeProduct(db: TypedClient, group: GroupRow, answer: LicensingResolution): Promise<boolean> {
  let write = db.from("style_groups").update(licensingValues(answer)).eq("id", group.id);
  write = group.licensor_id === null ? write.is("licensor_id", null) : write.eq("licensor_id", group.licensor_id);
  write = group.property_id === null ? write.is("property_id", null) : write.eq("property_id", group.property_id);
  const { data, error } = await write.select("id");
  if (error) throw new Error(`product ${group.sku}: ${error.message}`);
  return (data ?? []).length > 0;
}

/**
 * The product's own files. A file named for another style keeps that style's
 * licensing; a file with no style number and no licensing simply follows its product.
 */
async function writeFiles(db: TypedClient, group: GroupRow, answer: LicensingResolution): Promise<number> {
  const { data, error } = await db.from("assets").select("id, sku, licensor_id, property_id")
    .eq("style_group_id", group.id).eq("is_deleted", false);
  if (error) throw new Error(`files of ${group.sku}: ${error.message}`);
  const ids = (data ?? []).filter((file) =>
    (file.sku ? file.sku.toUpperCase() === group.sku.toUpperCase() : file.licensor_id !== null) &&
    (file.licensor_id !== answer.licensor_id || file.property_id !== answer.property_id)
  ).map((file) => file.id);
  for (let i = 0; i < ids.length; i += FILE_CHUNK) {
    const write = () => db.from("assets").update(licensingValues(answer)).in("id", ids.slice(i, i + FILE_CHUNK));
    // The product is already written, so the next pass would skip these files. Try once more here.
    const writeError = (await write()).error && (await write()).error;
    if (writeError) throw new Error(`files of ${group.sku}: ${writeError.message}`);
  }
  return ids.length;
}
