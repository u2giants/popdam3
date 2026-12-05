/**
 * Style grouping utilities.
 * A "style group" = all files sharing the same SKU folder on the NAS.
 * The SKU folder is the immediate parent directory of each asset file.
 */

/**
 * Extract the SKU folder name from a relative path.
 * Walks DOWN the directory tree (root → file) and returns the FIRST
 * (outermost) ancestor that looks like a SKU folder.
 * This ensures that all files inside a SKU folder — including those in
 * sub-folders like "AAE20DCBM01_SAMPLE_OLD" — are grouped under the
 * top-level SKU folder (e.g. "AAE20DCBM01").
 *
 * Returns null if no ancestor matches the SKU pattern
 * (must be purely alphanumeric, at least 7 characters, and contain both
 * letters and digits).
 *
 * Examples:
 *   "Decor/.../CSG10DYMU02/CSG10DYMU02_ART FILE.ai"
 *   → "CSG10DYMU02"
 *
 *   "Decor/.../AA021FPFRA03/ART/file.psd"
 *   → "AA021FPFRA03"
 *
 *   "Decor/.../AAE20DCBM01/AAE20DCBM01_SAMPLE_OLD/file.psd"
 *   → "AAE20DCBM01"  (outermost SKU wins, subfolder absorbed)
 *
 *   "Decor/.../3FZ93DYEC01/Professional Photos/3FZ93DYEC01_3-4.psd"
 *   → "3FZ93DYEC01"
 */
export function extractSkuFolder(relativePath: string): string | null {
  const parts = relativePath.split("/");
  if (parts.length < 2) return null;
  // Real SKU folders are purely alphanumeric, contain both letters and digits,
  // and are at least 7 characters. This skips category folders like
  // "B3M_3FZ - 3D Lenticular framed" while still accepting digit-leading SKUs
  // such as "3FZ93DYEC01".
  const SKU_PATTERN = /^[A-Za-z0-9]+$/;
  // Walk from root toward file — first (outermost) SKU match wins
  for (let i = 0; i < parts.length - 1; i++) {
    const folder = parts[i];
    if (SKU_PATTERN.test(folder) && folder.length >= 7 && /[A-Za-z]/.test(folder) && /\d/.test(folder)) {
      return folder;
    }
  }
  return null;
}

/** Use the database cover rank computed by compute_primary_sort_tier. */
export function selectPrimaryAsset(
  assets: Array<{ id: string; primary_sort_tier: number | null; created_at: string }>,
): string | null {
  let best: (typeof assets)[number] | undefined;
  for (const asset of assets) {
    const tier = asset.primary_sort_tier ?? Infinity;
    const bestTier = best?.primary_sort_tier ?? Infinity;
    if (
      !best || tier < bestTier || (tier === bestTier && (
        asset.created_at < best.created_at ||
        (asset.created_at === best.created_at && asset.id < best.id)
      ))
    ) {
      best = asset;
    }
  }
  return best?.id ?? null;
}

/** Keep the chosen primary identity and its derived thumbnail cache together. */
export function primaryAssetCacheFields(asset: {
  id: string;
  asset_type?: string | null;
  thumbnail_url?: string | null;
  thumbnail_error?: string | null;
}) {
  return {
    primary_asset_id: asset.id,
    primary_asset_type: asset.asset_type ?? null,
    primary_thumbnail_url: asset.thumbnail_url ?? null,
    primary_thumbnail_error: asset.thumbnail_error ?? null,
  };
}
