/**
 * Files older than SCAN_MIN_DATE stay out of PopDAM, except a tech pack,
 * licensing sheet or costing sheet whose style group already exists
 * (owner ruling 2026-12-24, #2022). Old artwork never enters this way, and
 * neither does anything that would need a new style group.
 */
import { extractSkuFolder } from "./style-grouping.ts";
import type { TypedClient } from "./typed-client.ts";

/** Same sheet names as FILENAME_LABELS in apps/worker/src/handlers/tag-finish.ts (test-enforced). */
const SHEET_NAME = /(?:^|[^a-z0-9])(?:tech[ _-]?pack|licens\w*[ _-]?sheet|costing[ _-]?sheet)(?:[^a-z0-9]|$)/;

export function isSheetFilename(filename: string): boolean {
  if (/\.jpe?g$/i.test(filename)) return false;
  return SHEET_NAME.test(filename.toLowerCase().replace(/\.[a-z0-9]+$/, ""));
}

export function isBeforeScanCutoff(modifiedAt: string, scanMinDate: string | null | undefined): boolean {
  if (!scanMinDate) return false;
  return new Date(modifiedAt).getTime() < new Date(scanMinDate).getTime();
}

type StyleGroupLookup = Pick<TypedClient, "from">;

/** Keeps a list of SKUs well inside the request URL limit. */
const SKUS_PER_LOOKUP = 200;

/** Of these pre-cutoff paths, the sheets whose style group is already in PopDAM. */
export async function admitOldSheets(db: StyleGroupLookup, relativePaths: string[]): Promise<string[]> {
  const skuByPath = new Map<string, string>();
  for (const path of relativePaths) {
    const sku = isSheetFilename(path.split("/").pop() ?? "") ? extractSkuFolder(path) : null;
    if (sku) skuByPath.set(path, sku);
  }

  const skus = [...new Set(skuByPath.values())];
  const existing = new Set<string>();
  for (let i = 0; i < skus.length; i += SKUS_PER_LOOKUP) {
    const { data, error } = await db.from("style_groups").select("sku").in("sku", skus.slice(i, i + SKUS_PER_LOOKUP));
    if (error) throw new Error(`style group lookup for old sheets failed: ${error.message}`);
    for (const row of data ?? []) existing.add(row.sku);
  }
  return [...skuByPath].filter(([, sku]) => existing.has(sku)).map(([path]) => path);
}
