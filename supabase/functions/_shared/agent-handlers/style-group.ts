/**
 * The style group a file joins when an agent reports it.
 */
import type { LicensingResolution } from "../licensing-resolution.ts";
import type { DerivedMetadata } from "../metadata-derivation.ts";
import { serviceClient } from "../service-client.ts";
import type { ParsedSku } from "../sku-parser.ts";
import { assignStyleGroup, isStrayFile, itemDetailFields, unassignStyleGroup } from "../style-group-assignment.ts";
import { extractSkuFolder } from "../style-grouping.ts";
import type { Database } from "../typed-client.ts";
import { INDEXED_WRITE_MEASUREMENT, logIndexedWriteResult } from "./indexed-write-log.ts";

type Tables = Database["public"]["Tables"];
type AssetUpdate = Tables["assets"]["Update"];

// ── Style group assignment helper ────────────────────────────────────

export function buildSkuFields(
  parsed: ParsedSku | null,
  licensing: LicensingResolution,
): AssetUpdate {
  const skuFields: AssetUpdate = parsed
    ? {
      sku: parsed.sku,
      mg01_code: parsed.mg01_code,
      mg01_name: parsed.mg01_name,
      mg02_code: parsed.mg02_code,
      mg02_name: parsed.mg02_name,
      mg03_code: parsed.mg03_code,
      mg03_name: parsed.mg03_name,
      size_code: parsed.size_code,
      size_name: parsed.size_name,
      sku_sequence: parsed.sku_sequence,
      division_code: parsed.division_code,
      division_name: parsed.division_name,
      // NOTE: is_licensed is intentionally EXCLUDED here.
      // ERP decides is_licensed when it knows the item; the folder flag is the fallback (#596).
    }
    : {};
  // Licensing fields come from the authoritative ColdLion item mirror, never
  // from filename character positions or folders. Explicit nulls clear stale
  // guesses when the source has no answer.
  skuFields.licensor_id = licensing.licensor_id;
  skuFields.property_id = licensing.property_id;
  skuFields.licensor_code = licensing.licensor_code;
  skuFields.licensor_name = licensing.licensor_name;
  skuFields.property_code = licensing.property_code;
  skuFields.property_name = licensing.property_name;
  return skuFields;
}

export async function assignToStyleGroup(
  relativePath: string,
  assetId: string,
  skuFields: Record<string, unknown>,
  derived: Pick<DerivedMetadata, "is_licensed">,
  licensing: LicensingResolution,
  db: ReturnType<typeof serviceClient>,
  existing?: { styleGroupId: string | null; group?: Record<string, unknown> | null },
  membershipOnly = false,
): Promise<void> {
  try {
    const sku = extractSkuFolder(relativePath);
    if (!sku) {
      // A path that yields no SKU must not keep a style group: the stale group
      // resolves the wrong licensor for the asset in the DAM libraries
      // (reconciler direction 1b) until the nightly rebuild would clear it.
      if (existing?.styleGroupId) await unassignStyleGroup(db, assetId);
      return;
    }

    // Derive folder_path as the path up to and including the SKU folder
    const parts = relativePath.split("/");
    const skuIdx = parts.lastIndexOf(sku);
    const folderPath = skuIdx >= 0 ? parts.slice(0, skuIdx + 1).join("/") : parts.slice(0, -1).join("/");

    // Keep style_groups licensing aligned with ERP-first licensing rule (#596)
    // An old sheet joins its group without rewriting the group's current details.
    const groupFields: Record<string, unknown> = membershipOnly ? { sku } : {
      sku,
      folder_path: folderPath,
      // Licensing is written only when ERP answered for this file; a file whose
      // name has no style number (e.g. a tech-pack PDF) must not blank its group.
      ...(licensing.is_licensed != null
        ? {
          is_licensed: licensing.is_licensed,
          licensor_id: licensing.licensor_id,
          licensor_code: skuFields.licensor_code ?? null,
          licensor_name: skuFields.licensor_name ?? null,
          property_id: licensing.property_id,
          property_code: skuFields.property_code ?? null,
          property_name: skuFields.property_name ?? null,
        }
        : {}),
      ...itemDetailFields(skuFields),
    };

    await assignStyleGroup(db, {
      assetId,
      sku,
      groupFields,
      existingGroup: existing?.group,
      currentStyleGroupId: existing?.styleGroupId,
      strayFile: isStrayFile(skuFields.sku, sku),
      onAssetUpdate: INDEXED_WRITE_MEASUREMENT
        ? (attempted, succeeded) => logIndexedWriteResult("public.assets", "style-group-assignment", attempted, succeeded)
        : undefined,
    });
  } catch (e) {
    // This is deliberately propagated. The bridge retries failed ingest calls,
    // making a post-write assignment failure visible and recoverable.
    throw new Error(`style group assignment failed for asset ${assetId}: ${(e as Error).message}`);
  }
}
