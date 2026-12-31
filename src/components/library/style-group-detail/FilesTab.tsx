import { Copy, Download, FolderOpen, Loader2, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SupersededLabels } from "@/hooks/useSupersededLabels";
import { formatFilename } from "@/lib/format-filename";
import { getAssetDisplayName, getPathDisplayModes } from "@/lib/path-utils";
import { cn } from "@/lib/utils";
import { fileTypeTileClass, formatSize } from "./parts";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface FilesTabProps extends Pick<StyleGroupDetail,
  | "assetsLoading" | "orderedAssets" | "localPrimaryId" | "thumbStrip" | "detailAsset" |
  "nasConfig" | "setSelectedAssetId" | "setCarouselIndex" | "setCover" | "handleAssetCheckout" |
  "handleOpenAssetFolder" | "handleCopyPath"
> {
  filesGrid: boolean;
  supersededLabels: SupersededLabels;
}

export function FilesTab({
  filesGrid, assetsLoading, orderedAssets, localPrimaryId, thumbStrip, detailAsset, nasConfig,
  setSelectedAssetId, setCarouselIndex, setCover, handleAssetCheckout, handleOpenAssetFolder,
  handleCopyPath, supersededLabels,
}: FilesTabProps) {
  return (
    <div className={cn("p-3", filesGrid ? "grid content-start gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]" : "space-y-1")}>
      {assetsLoading ? (
        <div className="flex items-center gap-2 text-[12px] text-muted-foreground py-6 justify-center">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading files…
        </div>
      ) : (
        orderedAssets.map((asset) => {
          const isCover = asset.id === localPrimaryId;
          const hasThumb = !!asset.thumbnail_url;
          const thumbIdx = thumbStrip.findIndex((a) => a.id === asset.id);
          const isViewing = asset.id === detailAsset?.id;
          // Faint text is too weak on the selected row's tinted background.
          const smallText = (faint: string) => (isViewing ? "text-foreground" : faint);
          const displayName = getAssetDisplayName(asset);
          const uncPath = nasConfig ? getPathDisplayModes(asset.relative_path, nasConfig, null).uncHost : null;

          return (
            <ContextMenu key={asset.id}>
              <ContextMenuTrigger asChild>
                <div
                  className={cn(
                    "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer transition-colors border",
                    isViewing
                      ? "bg-[var(--pd-accent-soft,hsl(var(--primary)/0.08))] border-[var(--pd-accent,hsl(var(--primary)/0.3))]"
                      : "border-transparent hover:bg-[hsl(var(--muted)/0.5)] hover:border-[var(--pd-border,hsl(var(--border)))]"
                  )}
                  aria-current={isViewing || undefined}
                  onClick={() => {
                    setSelectedAssetId(asset.id);
                    if (thumbIdx >= 0) setCarouselIndex(thumbIdx);
                  }}
                >
                  {/* Thumbnail, falling back to a file type tile */}
                  {hasThumb ? (
                    <div className="h-9 w-9 shrink-0 rounded-md overflow-hidden border border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface-2,hsl(var(--muted)/0.5))]">
                      <img
                        src={asset.thumbnail_url!}
                        alt={displayName}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "h-9 w-9 shrink-0 rounded-md flex items-center justify-center text-[10px] font-bold uppercase",
                        fileTypeTileClass(asset.file_type)
                      )}
                    >
                      {asset.file_type}
                    </div>
                  )}

                  {/* Info */}
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p className="font-mono text-[13px] font-[600] truncate" title={displayName}>
                      {formatFilename(displayName, filesGrid ? 34 : 26)}
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className={cn("text-[11px]", smallText("text-muted-foreground"))}>{formatSize(asset.file_size)}</span>
                      {hasThumb ? (
                        <span className={cn("text-[10px]", smallText("text-green-600 dark:text-green-400"))}>preview ready</span>
                      ) : (
                        <span className={cn("text-[10px]", smallText("text-muted-foreground/50"))}>no preview</span>
                      )}
                      {asset.workflow_status === "discontinued" && (
                        <Badge variant="outline" className={cn("text-[9px] h-4 px-1", smallText("text-muted-foreground/60"))}>Discontinued</Badge>
                      )}
                      {supersededLabels.get(asset.id)?.superseded && (
                        <Badge variant="outline" className={cn("text-[9px] h-4 px-1", smallText("text-muted-foreground/60"))}>Superseded</Badge>
                      )}
                      {isCover && (
                        <Badge variant="default" className="text-[9px] h-4 px-1 gap-0.5">
                          <Star className="h-2.5 w-2.5 fill-current" /> Cover
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {!isCover && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => setCover.mutate(asset.id)}
                            disabled={!hasThumb || setCover.isPending}
                          >
                            <Star className="h-3 w-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="text-xs">
                          {hasThumb ? "Set as cover" : "No thumbnail available"}
                        </TooltipContent>
                      </Tooltip>
                    )}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => handleAssetCheckout(asset.id)}
                        >
                          <Download className="h-3 w-3" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="left" className="text-xs">Download</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              </ContextMenuTrigger>

              <ContextMenuContent className="w-52">
                <ContextMenuItem onClick={() => handleAssetCheckout(asset.id)}>
                  <Download className="h-3.5 w-3.5 mr-2" />
                  Check Out &amp; Open
                </ContextMenuItem>
                {nasConfig && (
                  <ContextMenuItem onClick={() => handleOpenAssetFolder(asset)}>
                    <FolderOpen className="h-3.5 w-3.5 mr-2" />
                    Open Containing Folder
                  </ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem onClick={() => handleCopyPath(asset.relative_path, "relative path")}>
                  <Copy className="h-3.5 w-3.5 mr-2" />
                  Copy Relative Path
                </ContextMenuItem>
                {uncPath && (
                  <ContextMenuItem onClick={() => handleCopyPath(uncPath, "UNC path")}>
                    <Copy className="h-3.5 w-3.5 mr-2" />
                    Copy UNC Path
                  </ContextMenuItem>
                )}
              </ContextMenuContent>
            </ContextMenu>
          );
        })
      )}
    </div>
  );
}
