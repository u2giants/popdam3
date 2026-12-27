// The official Property of a style-guide file, from the licensor's own record of the
// file with the same name (#2206). One setting decides what the tagger does with it.
import { db, type DB } from "../supabase.js";
import { normalizePopSGTag, type PopSGTagCandidate } from "./popsg-tags.js";

export const OFFICIAL_PROPERTY_SETTING = "POPSG_OFFICIAL_PROPERTY";

export interface OfficialPropertySetting {
  // add: beside the folder's Property. replace: instead of it. off: not looked up.
  mode: "off" | "add" | "replace";
  // listed: look up all listed files unless lookupIds selects a subset.
  files: "all" | "listed";
  lookupIds?: ReadonlySet<string>;
  // File id -> a Property tag that file keeps: always with "add", otherwise only
  // while nothing else gives it one.
  listed: ReadonlyMap<string, string>;
}

export interface OfficialProperty {
  style_guide_file_id: string;
  property_name: string;
  source_system: string;
  resolution_id: string;
}

// Stored as { mode, files, listed: { "<Property name>": ["<file id>", ...] } }.
// Anything else is an error, so that a typing mistake cannot strip tags quietly.
export function parseOfficialPropertySetting(value: unknown): OfficialPropertySetting {
  if (value === null || value === undefined) return { mode: "off", files: "all", listed: new Map() };
  const { mode, files, listed = {}, lookupIds } = value as Record<string, unknown>;
  if ((mode !== "off" && mode !== "add" && mode !== "replace") || (files !== "all" && files !== "listed")
    || typeof listed !== "object" || listed === null) {
    throw new Error(`${OFFICIAL_PROPERTY_SETTING} is not valid`);
  }
  const byFile = new Map<string, string>();
  for (const [name, ids] of Object.entries(listed)) {
    if (!normalizePopSGTag(name) || !Array.isArray(ids)) throw new Error(`${OFFICIAL_PROPERTY_SETTING} is not valid`);
    for (const id of ids) byFile.set(String(id), name);
  }
  if (lookupIds === undefined) return { mode, files, listed: byFile };
  if (!Array.isArray(lookupIds) || lookupIds.some((id) => !byFile.has(id))) {
    throw new Error(`${OFFICIAL_PROPERTY_SETTING} is not valid`);
  }
  return { mode, files, listed: byFile, lookupIds: new Set(lookupIds) };
}

export async function readOfficialPropertySetting(client: DB = db()): Promise<OfficialPropertySetting> {
  const { data, error } = await client.from("admin_config").select("value")
    .eq("key", OFFICIAL_PROPERTY_SETTING).maybeSingle();
  if (error) throw new Error(`${OFFICIAL_PROPERTY_SETTING}: ${error.message}`);
  return parseOfficialPropertySetting(data?.value);
}

// One call for the whole batch. A failed call throws, so the batch is repeated
// instead of saving its files without their official Property.
export async function readOfficialProperties(
  fileIds: readonly string[],
  setting: OfficialPropertySetting,
  client: DB = db(),
): Promise<Map<string, OfficialProperty[]>> {
  const out = new Map<string, OfficialProperty[]>();
  if (setting.mode === "off") return out;
  const eligible = setting.lookupIds ?? setting.listed;
  const ids = setting.files === "all" ? [...fileIds] : fileIds.filter((id) => eligible.has(id));
  if (ids.length === 0) return out;
  const { data, error } = await client.rpc("popsg_file_official_properties", { p_file_ids: ids });
  if (error) throw new Error(`popsg_file_official_properties: ${error.message}`);
  // The API cuts an answer off at 1,000 rows without an error.
  if (data.length >= 1000) throw new Error("popsg_file_official_properties: answer may be cut off");
  for (const row of data) {
    const list = out.get(row.style_guide_file_id);
    if (list) list.push(row);
    else out.set(row.style_guide_file_id, [row]);
  }
  return out;
}

export function applyOfficialProperties(
  fileId: string,
  tags: readonly PopSGTagCandidate[],
  official: readonly OfficialProperty[],
  setting: OfficialPropertySetting,
): PopSGTagCandidate[] {
  // Saved as "path": a "filename" tag would spread to the folder's other files.
  const property = (name: string, evidence: Record<string, unknown>): PopSGTagCandidate => ({
    tag: normalizePopSGTag(name),
    display_name: name,
    facet: "property",
    source: "path",
    confidence: 1,
    inherited: true,
    evidence,
  });
  const found = official.map((row) => property(row.property_name, {
    official_property: row.property_name,
    source_system: row.source_system,
    resolution_id: row.resolution_id,
  }));
  const foundTags = new Set(found.map((tag) => tag.tag));
  const replacing = setting.mode === "replace" && found.length > 0;
  const out = tags.filter((tag) =>
    !(replacing && tag.facet === "property") && !(tag.source === "path" && foundTags.has(tag.tag)));
  out.push(...found);

  const listedName = setting.listed.get(fileId);
  if (!listedName) return out;
  const name = normalizePopSGTag(listedName);
  // "add" always keeps the listed name; the other modes only when nothing else gives a Property.
  if (out.some((tag) => tag.facet === "property" && (setting.mode !== "add" || tag.tag === name))) return out;
  const kept = property(listedName, { kept_property: listedName });
  return [...out.filter((tag) => tag.source !== "path" || tag.tag !== kept.tag), kept];
}
