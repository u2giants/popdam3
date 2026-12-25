/**
 * Idempotent, low-churn style-group assignment used by agent ingestion.
 *
 * Counts are deliberately not maintained here.  The database statement trigger
 * maintains the cache whenever style_group_id changes, and the worker's bounded
 * reconciliation operation repairs any historic drift.
 */

import type { Database } from "../../../src/integrations/supabase/types.ts";

type Tables = Database["public"]["Tables"];
type AssetUpdate = Tables["assets"]["Update"];

// db-columns-ok: a website test loads this file, so the server client's type cannot be used here.
// The rows and the column list are checked; the filters are not (#2109).
type QueryStart = (...args: any[]) => any;
/** Named, not an index signature: the client's own query class has none. */
type Query = { select: QueryStart; update: QueryStart; upsert: QueryStart };

export type StyleGroupAssignmentDb = {
  from(table: "style_groups" | "assets"): Query;
};

export type StyleGroupAssignment = {
  assetId: string;
  sku: string;
  groupFields: Record<string, unknown>;
  existingGroup?: Record<string, unknown> | null;
  currentStyleGroupId?: string | null;
  /** The file is named for another style: it supplies no group metadata. */
  strayFile?: boolean;
  onAssetUpdate?: (attempted: number, succeeded: number | null) => void;
};

export const STYLE_GROUP_ASSIGNMENT_COLUMNS = [
  "id",
  "sku",
  "folder_path",
  "is_licensed",
  "licensor_id",
  "licensor_code",
  "licensor_name",
  "property_id",
  "property_code",
  "property_name",
  "division_code",
  "division_name",
  "mg01_code",
  "mg01_name",
  "mg02_code",
  "mg02_name",
  "mg03_code",
  "mg03_name",
  "size_code",
  "size_name",
] as const satisfies ReadonlyArray<keyof Tables["style_groups"]["Row"]>;

/**
 * A file named for another style (a copied mockup left in this folder) carries that
 * other product's licensor and codes (#680). A longer or shorter form of the same
 * number (ABC123 / ABC123WB) is still this style.
 */
export function isStrayFile(fileSku: unknown, groupSku: string): boolean {
  if (typeof fileSku !== "string" || !fileSku) return false;
  const file = fileSku.toUpperCase();
  const group = groupSku.toUpperCase();
  return !file.startsWith(group) && !group.startsWith(file);
}

/**
 * The item details a file supplies to its group. A file whose name has no item
 * number (a room picture, an old artwork) knows none of them and must not blank
 * the group's (#2512). Nor does a file whose item ColdLion does not have: its
 * division is unknown (popcre/shared-db#8411).
 */
export function itemDetailFields(skuFields: Record<string, unknown>): Record<string, unknown> {
  if (!skuFields.sku) return {};
  return Object.fromEntries(
    ["division", "mg01", "mg02", "mg03", "size"].flatMap((kind) => [`${kind}_code`, `${kind}_name`])
      .filter((column) => skuFields.division_code || !column.startsWith("division"))
      .map((column) => [column, skuFields[column] ?? null]),
  );
}

/** A file read again keeps its division when ColdLion no longer answers for the same item. */
export function keepKnownDivision(skuFields: Record<string, unknown>, existing: Record<string, unknown> | null): void {
  if (skuFields.division_code || !skuFields.sku || existing?.sku !== skuFields.sku) return;
  delete skuFields.division_code;
  delete skuFields.division_name;
}

function sameValue(left: unknown, right: unknown): boolean {
  return (left ?? null) === (right ?? null);
}

export function changedStyleGroupFields(
  existing: Record<string, unknown>,
  desired: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(desired).filter(([key, value]) => !sameValue(existing[key], value)),
  );
}

/**
 * Complementary half of assignment: an asset whose path yields no SKU must not
 * keep a style group. A stale group keeps resolving the wrong licensor for the
 * asset through style_groups in the DAM libraries (reconciler direction 1b).
 * The `IS NOT NULL` guard keeps already-ungrouped assets from being rewritten.
 */
export async function unassignStyleGroup(
  db: StyleGroupAssignmentDb,
  assetId: string,
): Promise<void> {
  const cleared = await db.from("assets")
    .update({ style_group_id: null } satisfies AssetUpdate)
    .eq("id", assetId)
    .not("style_group_id", "is", null);
  if (cleared.error) throw new Error(`asset style group clear failed: ${cleared.error.message}`);
}

export async function assignStyleGroup(
  db: StyleGroupAssignmentDb,
  { assetId, sku, groupFields, existingGroup, currentStyleGroupId, strayFile, onAssetUpdate }: StyleGroupAssignment,
): Promise<{ groupId: string; created: boolean; metadataUpdated: boolean }> {
  let group = existingGroup;
  if (group === undefined) {
    const selected = await db.from("style_groups")
      .select(`id, ${Object.keys(groupFields).join(", ")}`)
      .eq("sku", sku)
      .maybeSingle();
    if (selected.error) throw new Error(`style group lookup failed: ${selected.error.message}`);
    group = selected.data as Record<string, unknown> | null;
  }
  let created = false;
  let metadataUpdated = false;

  if (!group) {
    // DO NOTHING on a concurrent creator. A second lookup obtains its id without
    // rewriting the same row and firing unnecessary search-document updates.
    const fields = strayFile ? { sku, folder_path: groupFields.folder_path } : groupFields;
    const inserted = await db.from("style_groups")
      .upsert(fields, { onConflict: "sku", ignoreDuplicates: true })
      .select("id")
      .maybeSingle();
    if (inserted.error) throw new Error(`style group create failed: ${inserted.error.message}`);
    group = inserted.data as Record<string, unknown> | null;
    created = !!group;

    if (!group) {
      const concurrent = await db.from("style_groups").select("id").eq("sku", sku).single();
      if (concurrent.error || !concurrent.data) {
        throw new Error(`style group concurrent lookup failed: ${concurrent.error?.message ?? "missing row"}`);
      }
      group = concurrent.data as Record<string, unknown>;
    }
  } else if (!strayFile) {
    const changed = changedStyleGroupFields(group, groupFields);
    if (Object.keys(changed).length > 0) {
      const updated = await db.from("style_groups").update(changed).eq("id", group.id).select("id").single();
      if (updated.error) throw new Error(`style group metadata update failed: ${updated.error.message}`);
      metadataUpdated = true;
    }
  }

  const groupId = group.id as string;
  // Conditional assignment keeps repeated scans from refreshing the asset's
  // search document when membership has not changed.
  if (currentStyleGroupId !== groupId) {
    const assignmentQuery = db.from("assets")
      .update({ style_group_id: groupId } satisfies AssetUpdate)
      .eq("id", assetId)
      // `neq` alone excludes NULL in SQL, leaving newly ingested assets ungrouped.
      .or(`style_group_id.is.null,style_group_id.neq.${groupId}`);
    const assignment = onAssetUpdate ? await assignmentQuery.select("id") : await assignmentQuery;
    onAssetUpdate?.(1, assignment.error ? 0 : assignment.data?.length ?? null);
    if (assignment.error) throw new Error(`asset style group assignment failed: ${assignment.error.message}`);
  }

  return { groupId, created, metadataUpdated };
}
