import { Download, FolderOpen, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

type FooterProps = Pick<StyleGroupDetail,
  | "groupAssets" | "detailAsset" | "nasConfig" | "handleDownloadAll" | "handleOpenAssetFolder"
>;

/** Sticky footer: download all, share and open folder. */
export function Footer({ groupAssets, detailAsset, nasConfig, handleDownloadAll, handleOpenAssetFolder }: FooterProps) {
  return (
    <div className="mt-auto flex-shrink-0 flex items-center gap-2 px-3 py-2.5 border-t border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))]">
      <Button
        className="flex-1 gap-1.5 text-[13px] h-8 bg-[var(--pd-accent,hsl(var(--primary)))] text-[var(--pd-accent-fg,hsl(var(--primary-foreground)))] hover:opacity-90"
        onClick={handleDownloadAll}
        disabled={!groupAssets || groupAssets.length === 0}
      >
        <Download className="h-3.5 w-3.5" />
        Download all
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={async () => {
              await navigator.clipboard.writeText(window.location.href);
              toast("Link copied");
            }}
          >
            <Share2 className="h-3.5 w-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">Share</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            disabled={!detailAsset || !nasConfig}
            onClick={() => { if (detailAsset) handleOpenAssetFolder(detailAsset); }}
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">Open folder</TooltipContent>
      </Tooltip>
    </div>
  );
}
