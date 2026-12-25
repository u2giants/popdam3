import { Box, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { cn } from "@/lib/utils";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

/* ── Hue-based gradient for placeholder hero ─────────────── */
function skuToHue(sku: string): number {
  let h = 0;
  for (let i = 0; i < sku.length; i++) h = (h * 31 + sku.charCodeAt(i)) & 0xffffff;
  return h % 360;
}

interface HeroProps extends Pick<StyleGroupDetail,
  | "displayThumbnail" | "thumbStrip" | "carouselIndex" | "setCarouselIndex" | "setSelectedAssetId"
  | "openMockupTool"
> {
  group: StyleGroup;
  split: boolean;
  compact: boolean;
  setLightboxUrl: (url: string) => void;
  onClose: () => void;
}

/** Preview picture with its badges, carousel arrows and mockup button. */
export function Hero({
  group, split, compact, setLightboxUrl, onClose, displayThumbnail, thumbStrip, carouselIndex,
  setCarouselIndex, setSelectedAssetId, openMockupTool,
}: HeroProps) {
  // Hero placeholder gradient hue
  const hue = skuToHue(group.sku);
  const heroInitials = group.sku.slice(0, 2).toUpperCase();

  // Category + stage label for hero
  const heroCategoryLabel = [group.product_category, group.stage].filter(Boolean).join(" · ");

  return (
    <div
      className="relative flex-shrink-0 overflow-hidden cursor-pointer"
      style={{
        // Split layout: a near-square preview fills the left column with
        // little dead space. Stacked: a short banner so the tabs get room.
        aspectRatio: split ? "1/1" : "16/10",
        maxHeight: split ? "52vh" : compact ? "26vh" : "34vh",
      }}
      onClick={() => { if (displayThumbnail) setLightboxUrl(displayThumbnail); }}
    >
      {displayThumbnail ? (
        <img src={displayThumbnail} alt={group.sku} className="h-full w-full object-contain bg-[var(--pd-surface-2,hsl(var(--muted)/0.5))]" />
      ) : (
        <div
          className="h-full w-full flex items-center justify-center text-white/60 text-3xl font-black select-none"
          style={{
            background: `linear-gradient(135deg, hsl(${hue},55%,38%) 0%, hsl(${(hue + 40) % 360},45%,26%) 100%)`,
          }}
        >
          {heroInitials}
        </div>
      )}

      {/* Licensed / Generic badge — top-left */}
      <div className="absolute top-2 left-2">
        {group.is_licensed ? (
          <span className="rounded-md px-2 py-0.5 text-[10px] font-semibold bg-black/50 backdrop-blur-sm text-yellow-300 border border-yellow-400/30">
            Licensed
          </span>
        ) : (
          <span className="rounded-md px-2 py-0.5 text-[10px] font-semibold bg-black/40 backdrop-blur-sm text-white/75 border border-white/15">
            Generic
          </span>
        )}
      </div>

      {/* Product mockup — top-right, beside Close; uses the thumbnail currently in the hero */}
      {displayThumbnail && (
        <button
          className={cn("absolute top-2 h-7 w-7 rounded-full bg-black/45 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white hover:bg-black/65 transition-colors", split ? "right-2" : "right-11")}
          onClick={(e) => {
            e.stopPropagation();
            openMockupTool();
          }}
          aria-label="Create product mockup"
          title="Create product mockup"
        >
          <Box className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Close button — top-right (in the split layout it sits on the tab bar) */}
      {!split && <button
        className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/45 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white hover:bg-black/65 transition-colors"
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        aria-label="Close"
      >
        <X className="h-3.5 w-3.5" />
      </button>}

      {/* Category label — bottom-left */}
      {heroCategoryLabel && (
        <div className="absolute bottom-2 left-2">
          <span className="rounded-md px-2 py-0.5 text-[10px] font-medium bg-black/45 backdrop-blur-sm text-white/90 border border-white/10">
            {heroCategoryLabel}
          </span>
        </div>
      )}

      {/* Carousel arrows — only if multiple thumbnails */}
      {thumbStrip.length > 1 && (
        <>
          <button
            className="absolute left-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/70 transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedAssetId(null);
              setCarouselIndex((i) => (i === 0 ? thumbStrip.length - 1 : i - 1));
            }}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/70 transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedAssetId(null);
              setCarouselIndex((i) => (i === thumbStrip.length - 1 ? 0 : i + 1));
            }}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="absolute bottom-2 right-2 rounded-full bg-black/50 backdrop-blur-sm px-2 py-0.5 text-[10px] text-white">
            {carouselIndex + 1}/{thumbStrip.length}
          </div>
        </>
      )}
    </div>
  );
}
