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
 */
import type { Database, TypedClient } from "../typed-client.ts";
import type { ParsedSku } from "../sku-parser.ts";
import { type LicensingResolution, loadAuthoritativeLicensingMaps, resolveAuthoritativeLicensing } from "../licensing-resolution.ts";

export const FOLLOW_COLDLION_MODE = "follow-coldlion";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = 100;
/** Each file write also rebuilds its search record; keep one statement well under 8 seconds. */
const FILE_CHUNK = 20;

type GroupRow = Pick<Database["public"]["Tables"]["style_groups"]["Row"], "id" | "sku" | "division_code" | "is_licensed" | "licensor_id" | "property_id">;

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
  const maps = groups.length ? await deps.loadMaps(db, groups.map((group) => group.sku)) : undefined;

  let updated = 0;
  let filesUpdated = 0;
  for (const group of groups) {
    // The resolver reads only the style number and division.
    const item = { sku: group.sku, division_code: group.division_code } as ParsedSku;
    const answer = await deps.resolve(db, group.is_licensed === true, item, maps);
    if (answer.is_licensed !== true || !answer.licensor_id || !answer.property_id) continue;
    if (group.licensor_id === answer.licensor_id && group.property_id === answer.property_id) continue;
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
    const { error: writeError } = await db.from("assets").update(licensingValues(answer)).in("id", ids.slice(i, i + FILE_CHUNK));
    if (writeError) throw new Error(`files of ${group.sku}: ${writeError.message}`);
  }
  return ids.length;
}
