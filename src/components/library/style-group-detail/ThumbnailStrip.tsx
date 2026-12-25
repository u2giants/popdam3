import { Star } from "lucide-react";
import { getAssetDisplayName } from "@/lib/path-utils";
import { cn } from "@/lib/utils";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface ThumbnailStripProps extends Pick<StyleGroupDetail,
  | "thumbStrip" | "detailAsset" | "localPrimaryId" | "setCarouselIndex" | "setSelectedAssetId"
> {
  split: boolean;
  compact: boolean;
}

export function ThumbnailStrip({
  split, compact, thumbStrip, detailAsset, localPrimaryId, setCarouselIndex, setSelectedAssetId,
}: ThumbnailStripProps) {
  if (thumbStrip.length <= 1) return null;

  return (
    <div className={cn(
      "flex flex-wrap gap-1 px-3 max-h-24 overflow-y-auto bg-[var(--pd-surface-2,hsl(var(--muted)/0.3))] border-b border-[var(--pd-border,hsl(var(--border)))]",
      compact ? "py-1" : "py-1.5",
    )}>
      {thumbStrip.map((a, idx) => (
        <button
          key={a.id}
          className={cn(
            "relative shrink-0 rounded overflow-hidden border-2 transition-colors",
            split ? "h-11 w-11" : compact ? "h-7 w-7" : "h-9 w-9",
            detailAsset?.id === a.id ? "border-primary" : "border-transparent hover:border-muted-foreground/30"
          )}
          onClick={() => { setSelectedAssetId(null); setCarouselIndex(idx); }}
        >
          <img src={a.thumbnail_url!} alt={getAssetDisplayName(a)} className="h-full w-full object-cover" />
          {a.id === localPrimaryId && (
            <Star
              aria-label="Cover image"
              className="absolute top-0.5 left-0.5 h-2.5 w-2.5 fill-amber-400 text-amber-500 drop-shadow"
            />
          )}
        </button>
      ))}
    </div>
  );
}
