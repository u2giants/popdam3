import { okOrThrow, rowOrThrow } from "../db-result.js";
import { db, type DB } from "../supabase.js";
import type { BatchResult, OpState } from "../types.js";

/**
 * backfill-sku-names: where a file or its Style Group still shows a Licensor or
 * Property code instead of a name, save the official name (#2105).
 *
 * Only the name is written, and only while it still equals the code: a real
 * name, an unknown code and a concurrent edit are all left alone. The file and
 * its group are checked separately, because one can be right while the other is not.
 */
const BATCH_SIZE = 500;
/** Elsewhere these two codes mean Big Theme and Little Theme, or a book line. */
const LICENSED_DIVISIONS = ["CW001", "SP001"];

interface FileRow {
  id: string;
  style_group_id: string | null;
  division_code: string;
  licensor_code: string;
  licensor_name: string | null;
  property_code: string | null;
  property_name: string | null;
}

interface Named {
  id: string;
  name: string | null;
}

const only = <T>(rows: T[] | null): T | null => rows?.length === 1 ? rows[0] : null;

/** The entity ColdLion's code stands for, from the curated source map. */
async function mappedId(client: DB, kind: "licensor" | "property", division: string, code: string): Promise<string | null> {
  const row = rowOrThrow(await client.schema("core").from("taxonomy_source_ref").select("entity_id")
    .eq("entity_table", kind).eq("source_system", "coldlion").eq("source_table", "merchGroupDetails")
    .eq("source_id", `EDGEHOME/${division}/${kind === "licensor" ? "05" : "06"}/${code}`).maybeSingle(), `the ${kind} source map`);
  return row?.entity_id ?? null;
}

/**
 * The same order as the server's resolveAuthoritativeLicensing: the source map
 * first, then the code itself. The map must win, because DC and HP are still
 * present as retired Licensor rows while both belong to Warner Bros.
 */
async function findLicensor(client: DB, division: string, code: string): Promise<Named | null> {
  const id = await mappedId(client, "licensor", division, code);
  const query = client.schema("core").from("licensor").select("id, name");
  return only(rowOrThrow(await (id ? query.eq("id", id) : query.eq("code", code).eq("status", "active")).limit(2), "the licensor") as Named[] | null);
}

/** A Property code is unique only under its Licensor, so it is never looked up alone. */
async function findProperty(client: DB, division: string, licensorId: string, code: string): Promise<Named | null> {
  const properties = () => client.schema("core").from("property").select("id, name").eq("licensor_id", licensorId);
  const id = await mappedId(client, "property", division, code);
  const mapped = id ? only(rowOrThrow(await properties().eq("id", id).limit(2), "the property") as Named[] | null) : null;
  return mapped ?? only(rowOrThrow(await properties().eq("code", code).limit(2), "the property") as Named[] | null);
}

/** Runs each distinct lookup once per batch. */
function remember<T>(): (key: string, load: () => Promise<T>) => Promise<T> {
  const found = new Map<string, Promise<T>>();
  return (key, load) => {
    if (!found.has(key)) found.set(key, load());
    return found.get(key)!;
  };
}

export async function handleBackfillSkuNames(op: OpState, client: DB = db()): Promise<BatchResult> {
  const after = typeof op.cursor === "string" ? op.cursor : null;
  const updatedFiles = new Set<string>();
  const updatedGroups = new Set<string>();
  const counts = () => ({ assets_updated: updatedFiles.size, groups_updated: updatedGroups.size });

  try {
    let query = client.from("assets")
      .select("id, style_group_id, division_code, licensor_code, licensor_name, property_code, property_name")
      .eq("is_deleted", false).not("sku", "is", null).not("licensor_code", "is", null)
      .in("division_code", LICENSED_DIVISIONS);
    if (after) query = query.gt("id", after);
    const files = (rowOrThrow(await query.order("id").limit(BATCH_SIZE), "the files") ?? []) as FileRow[];

    const licensorOnce = remember<Named | null>();
    const propertyOnce = remember<Named | null>();

    for (const file of files) {
      const { division_code: division, licensor_code: licensorCode, property_code: propertyCode } = file;
      const licensorIsCode = file.licensor_name === licensorCode;
      const propertyIsCode = propertyCode !== null && file.property_name === propertyCode;
      if (!licensorIsCode && !propertyIsCode) continue;

      const licensor = await licensorOnce(`${division}|${licensorCode}`, () => findLicensor(client, division, licensorCode));
      if (!licensor) continue;

      /** The group first: once the file is right, a retry no longer finds its group. */
      const save = async (field: "licensor" | "property", code: string, name: string | null) => {
        if (!name?.trim() || name === code) return;
        for (const [table, id, updated] of [
          ["style_groups", file.style_group_id, updatedGroups],
          ["assets", file.id, updatedFiles],
        ] as const) {
          if (!id) continue;
          const { data } = okOrThrow(await client.from(table).update({ [`${field}_name`]: name })
            .eq("id", id).eq("division_code", division).eq("licensor_code", licensorCode)
            .eq(`${field}_code`, code).eq(`${field}_name`, code)
            .select("id"), table === "assets" ? "the file" : "the group");
          if (data?.length) updated.add(id);
        }
      };

      if (licensorIsCode) await save("licensor", licensorCode, licensor.name);
      if (propertyIsCode) {
        const property = await propertyOnce(`${division}|${licensor.id}|${propertyCode}`,
          () => findProperty(client, division, licensor.id, propertyCode));
        await save("property", propertyCode, property?.name ?? null);
      }
    }

    const done = files.length < BATCH_SIZE;
    return { ok: true, done, assets_checked: files.length, ...counts(), nextOffset: files.at(-1)?.id ?? null };
  } catch (error) {
    // The page is read again on retry, so its files are not counted as checked yet.
    // What was already saved is counted now, because the retry no longer finds it.
    return { ok: false, done: false, error: error instanceof Error ? error.message : String(error), assets_checked: 0, ...counts() };
  }
}
