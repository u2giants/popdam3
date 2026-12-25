interface RenderNeedAsset {
  thumbnail_url: string | null;
  hires_url: string | null;
  quick_hash: string | null;
  thumbnail_error: string | null;
  width: number | null;
  height: number | null;
}

const HIRES_BACKFILL_PER_REQUEST = 3;

/**
 * Does a file that already has a picture still need a render? The change check and
 * the render queue both ask here: when they disagreed, every scan picked the same
 * files and refused them again (#2197). Unknown size is stored as 0 or null.
 */
export function needsHiresRender(asset: RenderNeedAsset): boolean {
  if (!asset.thumbnail_url || !asset.quick_hash || asset.hires_url || asset.thumbnail_error) return false;
  return !(asset.width && asset.height && Math.max(asset.width, asset.height) < 800);
}

// Each change-check request has its own allowance. Return the stored thumbnail
// identity with each selection so rendering can reuse its object name.
export function createHiresBackfillSelector() {
  let remaining = HIRES_BACKFILL_PER_REQUEST;
  return (asset: RenderNeedAsset, path: string, eligible: boolean) => {
    if (!eligible || !remaining || !needsHiresRender(asset)) return null;
    remaining--;
    return { relative_path: path, quick_hash: asset.quick_hash!, thumbnail_url: asset.thumbnail_url! };
  };
}

export function knownDimensions(width: number, height: number) {
  return width > 0 && height > 0 ? { width, height } : {};
}

/**
 * Marks a stored picture out of date; the small one stays visible until the next render.
 * A null size means "content changed"; a size that was never recorded is stored as 0.
 */
export const PICTURE_OUT_OF_DATE = { hires_url: null, width: null, height: null };

interface ContentHashes {
  quick_hash?: string | null;
  quick_hash_version?: number | null;
  content_sha256?: string | null;
}

/** True only on proof: hashes that are missing or from different versions prove nothing. */
export function contentChanged(stored: ContentHashes, incoming: ContentHashes): boolean {
  const differs = (a?: string | null, b?: string | null) => !!a && !!b && a !== b;
  return (stored.quick_hash_version === incoming.quick_hash_version && differs(stored.quick_hash, incoming.quick_hash)) ||
    differs(stored.content_sha256, incoming.content_sha256);
}

/**
 * Renders reuse one storage name that browsers cache for a year, so an edited file
 * needs a new address. The suffix comes from its saved date only: the same content
 * always gets the same address, and a never-edited file keeps its plain one. A file
 * replaced by a version with an older date counts as edited, now and in later renders.
 */
export function versionedPictureUrl(
  url: string,
  asset: { modified_at?: string | null; created_at?: string | null; width?: number | null; thumbnail_url?: string | null },
): string {
  const modified = Date.parse(asset.modified_at ?? "");
  const edited = modified > Date.parse(asset.created_at ?? "") || asset.width === null || !!asset.thumbnail_url?.includes("?v=");
  if (!edited || Number.isNaN(modified)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${modified}`;
}
