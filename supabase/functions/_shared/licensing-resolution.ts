/** Resolve licensing from the ColdLion item mirror and curated taxonomy only. */

import type { TypedClient } from "./typed-client.ts";
import type { ParsedSku } from "./sku-parser.ts";
import { canonicalItems } from "./canonical-erp-items.ts";

interface ErpLicensing {
  division_code: string | null;
  licensor_code: string | null;
  property_code: string | null;
  /** ColdLion's own licensor code (MG05); licensor_code above follows the property's owner. */
  mg05_code?: string | null;
}

interface SourceIdentity {
  id: string;
  name: string | null;
}

export interface LicensingResolution {
  licensor_id: string | null;
  property_id: string | null;
  licensor_code: string | null;
  licensor_name: string | null;
  property_code: string | null;
  property_name: string | null;
  unresolved_licensor: boolean;
  unresolved_property: boolean;
  reason: string | null;
  /** ERP's answer when the item is in the mirror; null leaves the folder rule in charge. */
  is_licensed?: boolean | null;
}

export interface LicensingMaps {
  erpByStyleAndDivision: Map<string, ErpLicensing>;
  /** Style numbers that exist in exactly one ERP division. */
  erpByStyle: Map<string, ErpLicensing>;
  licensorsBySourceId: Map<string, SourceIdentity>;
  propertiesBySourceId: Map<string, SourceIdentity & { licensor_id: string }>;
  licensorsByCode: Map<string, SourceIdentity>;
  propertiesByLicensorAndCode: Map<string, SourceIdentity>;
}

const INGEST_CACHE_TTL_MS = 60_000;
const INGEST_CACHE_LIMIT = 2_000;
const ingestCache = new Map<string, { result: LicensingResolution | null; expiresAt: number }>();

function itemKey(styleNumber: string | null, divisionCode: string | null): string {
  return `${divisionCode ?? ""}|${styleNumber}`;
}

const emptyResolution = (reason: string | null, unresolved: boolean): LicensingResolution => ({
  licensor_id: null,
  property_id: null,
  licensor_code: null,
  licensor_name: null,
  property_code: null,
  property_name: null,
  unresolved_licensor: unresolved,
  unresolved_property: unresolved,
  reason,
});

function coldLionSourceId(divisionCode: string, mgTypeCode: "05" | "06", mgCode: string): string {
  return `EDGEHOME/${divisionCode}/${mgTypeCode}/${mgCode}`;
}

/** Map of key → value keeping only keys that occur exactly once (a duplicated code is ambiguous). */
function uniqueByKey<T>(entries: Array<[string | null, T]>): Map<string, T> {
  const counts = new Map<string, number>();
  for (const [key] of entries) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Map(entries.filter(([key]) => key && counts.get(key) === 1) as Array<[string, T]>);
}

async function licensorByCode(db: TypedClient, code: string, maps?: LicensingMaps): Promise<SourceIdentity | null> {
  if (maps) return maps.licensorsByCode.get(code) ?? null;
  const { data, error } = await db.schema("core").from("licensor").select("id, name").eq("code", code).limit(2);
  if (error) throw new Error(`Licensor code lookup failed: ${error.message}`);
  return data?.length === 1 ? { id: data[0].id, name: data[0].name } : null;
}

async function propertyByCode(db: TypedClient, licensorId: string, code: string, maps?: LicensingMaps): Promise<SourceIdentity | null> {
  if (maps) return maps.propertiesByLicensorAndCode.get(`${licensorId}|${code}`) ?? null;
  const { data, error } = await db.schema("core").from("property").select("id, name")
    .eq("licensor_id", licensorId).eq("code", code).limit(2);
  if (error) throw new Error(`Property code lookup failed: ${error.message}`);
  return data?.length === 1 ? { id: data[0].id, name: data[0].name } : null;
}

export async function loadAuthoritativeLicensingMaps(
  db: TypedClient,
  styleNumbers: string[],
): Promise<LicensingMaps> {
  const erpPromise = styleNumbers.length > 0
    ? canonicalItems(db).select("style_number, division_code, licensor_code, property_code, mg05_code, is_current")
      .in("style_number", [...new Set(styleNumbers)])
    : Promise.resolve({ data: [], error: null });
  const [
    { data: erpRows, error: erpError },
    { data: refs, error: refError },
    { data: properties, error: propertyError },
    { data: licensors, error: licensorError },
  ] = await Promise.all([
    erpPromise,
    db.schema("core").from("taxonomy_source_ref").select("entity_table, entity_id, source_id, source_name")
      .eq("source_system", "coldlion").eq("source_table", "merchGroupDetails")
      .in("entity_table", ["licensor", "property"]),
    db.schema("core").from("property").select("id, licensor_id, code, name"),
    db.schema("core").from("licensor").select("id, code, name"),
  ]);
  if (erpError) throw new Error(`Authoritative ColdLion item mirror failed: ${erpError.message}`);
  if (refError) throw new Error(`Authoritative licensing source references failed: ${refError.message}`);
  if (propertyError) throw new Error(`Authoritative property catalog failed: ${propertyError.message}`);
  if (licensorError) throw new Error(`Authoritative licensor catalog failed: ${licensorError.message}`);

  // An item listed twice, once not current, has one answer: the current row (popcre/shared-db#7835).
  const current = new Set((erpRows ?? []).filter((row) => row.is_current !== false).map((row) => row.style_number));
  const items = (erpRows ?? []).filter((row) => row.is_current !== false || !current.has(row.style_number));
  const propertyParents = new Map((properties ?? []).map((row) => [row.id, row.licensor_id]));
  return {
    erpByStyleAndDivision: new Map(items.map((row) => [itemKey(row.style_number, row.division_code), row])),
    erpByStyle: uniqueByKey(items.map((row) => [row.style_number, row])),
    licensorsBySourceId: new Map(
      (refs ?? []).filter((row) => row.entity_table === "licensor")
        .map((row) => [row.source_id, { id: row.entity_id, name: row.source_name }]),
    ),
    propertiesBySourceId: new Map(
      (refs ?? []).filter((row) => row.entity_table === "property")
        .map((row) => [row.source_id, {
          id: row.entity_id,
          name: row.source_name,
          licensor_id: propertyParents.get(row.entity_id) ?? "",
        }]),
    ),
    licensorsByCode: uniqueByKey((licensors ?? []).map((row) => [row.code, { id: row.id, name: row.name }])),
    propertiesByLicensorAndCode: uniqueByKey(
      (properties ?? []).map((row) => [row.code ? `${row.licensor_id}|${row.code}` : null, { id: row.id, name: row.name }]),
    ),
  };
}

async function licensorBySlotCode(
  db: TypedClient,
  divisionCode: string,
  code: string,
  maps?: LicensingMaps,
): Promise<SourceIdentity | null> {
  const sourceId = coldLionSourceId(divisionCode, "05", code);
  let licensor: SourceIdentity | null = maps?.licensorsBySourceId.get(sourceId) ?? null;
  if (!maps) {
    const { data, error } = await db.schema("core").from("taxonomy_source_ref")
      .select("entity_id, source_name").eq("entity_table", "licensor").eq("source_system", "coldlion")
      .eq("source_table", "merchGroupDetails").eq("source_id", sourceId).maybeSingle();
    if (error) throw new Error(`Authoritative licensor lookup failed: ${error.message}`);
    licensor = data ? { id: data.entity_id, name: data.source_name } : null;
  }
  // The curated source map is sparse; core.licensor carries the same ColdLion code.
  return licensor ?? await licensorByCode(db, code, maps);
}

/**
 * ColdLion's licensor code and property code can name different licensors, and
 * the item mirror then answers with the property's owner. Either can be the
 * right one. A stored MG05 match is only a candidate for #2175, since scans
 * also populate it. Never keep a Property outside that Licensor's catalog.
 */
async function correctedProductLicensing(
  db: TypedClient,
  sku: string,
  erp: ErpLicensing,
  mirrorLicensorId: string,
  maps?: LicensingMaps,
): Promise<LicensingResolution | null> {
  if (!erp.mg05_code || !erp.division_code || erp.mg05_code === erp.licensor_code) return null;
  const slotLicensor = await licensorBySlotCode(db, erp.division_code, erp.mg05_code, maps);
  if (!slotLicensor || slotLicensor.id === mirrorLicensorId) return null;
  const { data, error } = await db.from("style_groups")
    .select("licensor_id, licensor_code, licensor_name, property_id")
    .eq("sku", sku).eq("licensor_id", slotLicensor.id).limit(1).maybeSingle();
  if (error) throw new Error(`Product licensing lookup failed: ${error.message}`);
  if (!data?.property_id) return null;
  const { data: property, error: propertyError } = await db.schema("core").from("property")
    .select("id, code, name").eq("id", data.property_id).eq("licensor_id", slotLicensor.id).maybeSingle();
  if (propertyError) throw new Error(`Authoritative property relationship lookup failed: ${propertyError.message}`);
  if (!property) return null;
  return {
    is_licensed: true,
    licensor_id: data.licensor_id,
    licensor_code: data.licensor_code,
    licensor_name: data.licensor_name,
    property_id: property.id,
    property_code: property.code,
    property_name: property.name,
    unresolved_licensor: false,
    unresolved_property: false,
    reason: "kept_corrected_product_licensing",
  };
}

export async function resolveAuthoritativeLicensing(
  db: TypedClient,
  isLicensed: boolean,
  parsed: ParsedSku | null,
  maps?: LicensingMaps,
): Promise<LicensingResolution> {
  // ERP (the ColdLion item mirror) decides licensing whenever it knows the
  // style number; the folder-derived flag only applies to items ERP lacks.
  if (!parsed) return isLicensed ? emptyResolution("licensed_asset_has_no_parseable_sku", true) : emptyResolution(null, false);

  const result = maps
    ? await lookupLicensing(db, parsed, maps)
    : await lookupIngestLicensing(db, parsed);
  // A missing item has no ERP answer. Apply the folder rule on each call,
  // even when another folder already looked up the same style and division.
  return result ?? (isLicensed ? emptyResolution("sku_not_in_coldlion_item_mirror", true) : emptyResolution(null, false));
}

async function lookupIngestLicensing(db: TypedClient, parsed: ParsedSku): Promise<LicensingResolution | null> {
  const key = JSON.stringify([parsed.sku, parsed.division_code]);
  const cached = ingestCache.get(key);
  if (cached && Date.now() < cached.expiresAt) return cached.result && { ...cached.result };

  // Only completed lookups reach the cache. Reinsert expired keys at the end
  // so eviction removes the oldest stored answer first.
  const result = await lookupLicensing(db, parsed);
  ingestCache.delete(key);
  if (ingestCache.size >= INGEST_CACHE_LIMIT) {
    const oldest = ingestCache.keys().next().value;
    if (oldest !== undefined) ingestCache.delete(oldest);
  }
  ingestCache.set(key, { result, expiresAt: Date.now() + INGEST_CACHE_TTL_MS });
  return result && { ...result };
}

async function lookupLicensing(
  db: TypedClient,
  parsed: ParsedSku,
  maps?: LicensingMaps,
): Promise<LicensingResolution | null> {
  let erp: ErpLicensing | null = maps?.erpByStyleAndDivision.get(itemKey(parsed.sku, parsed.division_code)) ?? null;
  if (!maps && parsed.division_code) {
    const { data, error } = await canonicalItems(db)
      .select("division_code, licensor_code, property_code, mg05_code")
      .eq("style_number", parsed.sku)
      .eq("division_code", parsed.division_code)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Authoritative ColdLion item lookup failed: ${error.message}`);
    erp = data;
  }
  // Without a division, or when it does not match, a style
  // number that exists in only one ERP division is still an exact match.
  if (!erp) {
    if (maps) erp = maps.erpByStyle.get(parsed.sku) ?? null;
    else {
      const { data, error } = await canonicalItems(db)
        .select("division_code, licensor_code, property_code, mg05_code")
        .eq("style_number", parsed.sku)
        .limit(2);
      if (error) throw new Error(`Authoritative ColdLion item lookup failed: ${error.message}`);
      erp = data?.length === 1 ? data[0] : null;
    }
  }
  if (!erp) return null;
  if (!erp.licensor_code) return { ...emptyResolution(null, false), is_licensed: false };
  if (!erp.division_code || !["CW001", "SP001"].includes(erp.division_code)) {
    // ERP knows the item and files it outside the licensed divisions: not licensed.
    return { ...emptyResolution(null, false), is_licensed: false };
  }

  const licensor = await licensorBySlotCode(db, erp.division_code, erp.licensor_code, maps);
  if (!licensor) return { ...emptyResolution("licensor_code_not_in_taxonomy", true), licensor_code: erp.licensor_code, is_licensed: true };

  const corrected = await correctedProductLicensing(db, parsed.sku, erp, licensor.id, maps);
  if (corrected) return corrected;

  if (!erp.property_code) {
    return {
      ...emptyResolution("coldlion_item_has_no_property_code", true),
      licensor_id: licensor.id,
      licensor_code: erp.licensor_code,
      licensor_name: licensor.name,
      unresolved_licensor: false,
      is_licensed: true,
    };
  }

  const propertySourceId = coldLionSourceId(erp.division_code, "06", erp.property_code);
  let property: SourceIdentity | null = null;
  if (maps) {
    const candidate = maps.propertiesBySourceId.get(propertySourceId);
    property = candidate?.licensor_id === licensor.id ? candidate : null;
  } else {
    const { data: ref, error: refError } = await db.schema("core").from("taxonomy_source_ref")
      .select("entity_id, source_name").eq("entity_table", "property").eq("source_system", "coldlion")
      .eq("source_table", "merchGroupDetails").eq("source_id", propertySourceId).maybeSingle();
    if (refError) throw new Error(`Authoritative property source lookup failed: ${refError.message}`);
    if (ref) {
      const { data, error } = await db.schema("core").from("property").select("id")
        .eq("id", ref.entity_id).eq("licensor_id", licensor.id).maybeSingle();
      if (error) throw new Error(`Authoritative property relationship lookup failed: ${error.message}`);
      property = data ? { id: data.id, name: ref.source_name } : null;
    }
  }

  property ??= await propertyByCode(db, licensor.id, erp.property_code, maps);

  return {
    is_licensed: true,
    licensor_id: licensor.id,
    property_id: property?.id ?? null,
    licensor_code: erp.licensor_code,
    licensor_name: licensor.name,
    property_code: erp.property_code,
    property_name: property?.name ?? null,
    unresolved_licensor: false,
    unresolved_property: !property,
    reason: property ? null : "property_source_key_not_linked_to_licensor",
  };
}
