interface BackfillAsset {
  thumbnail_url: string | null;
  hires_url: string | null;
  quick_hash: string | null;
  thumbnail_error: string | null;
  width: number | null;
  height: number | null;
}

// Each change-check request has its own allowance. Return the stored thumbnail
// identity with each selection so rendering can reuse its object name.
export function createHiresBackfillSelector() {
  let remaining = 10;
  return (asset: BackfillAsset, path: string, eligible: boolean) => {
    if (
      !eligible || !remaining || !asset.thumbnail_url || !asset.quick_hash ||
      asset.hires_url || asset.thumbnail_error
    ) return null;
    if (asset.width && asset.height && Math.max(asset.width, asset.height) < 800) return null;
    remaining--;
    return { relative_path: path, quick_hash: asset.quick_hash, thumbnail_url: asset.thumbnail_url };
  };
}

export function knownDimensions(width: number, height: number) {
  return width > 0 && height > 0 ? { width, height } : {};
}
