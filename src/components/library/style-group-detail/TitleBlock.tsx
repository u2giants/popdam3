import { Loader2, Sparkles } from "lucide-react";
import CheckoutBar from "@/components/library/CheckoutBar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { cn } from "@/lib/utils";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface TitleBlockProps extends Pick<StyleGroupDetail, "itemDescription" | "detailAsset" | "aiTagging" | "handleAiTag"> {
  group: StyleGroup;
  split: boolean;
  compact: boolean;
}

export function TitleBlock({ group, split, compact, itemDescription, detailAsset, aiTagging, handleAiTag }: TitleBlockProps) {
  // WfTag label from detailAsset
  const wfStatus = detailAsset?.workflow_status;

  // Build "Category · Stage" for title block
  const titleSubline = [group.product_category, group.stage].filter(Boolean).join(" · ");

  return (
    <div className={cn(
      "flex-shrink-0 px-4 border-b border-[var(--pd-border,hsl(var(--border)))]",
      compact ? "pt-1.5 pb-1.5" : "pt-3 pb-2",
    )}>
      <div className="flex items-start justify-between gap-2">
        <div className={cn("min-w-0 flex-1", compact ? "space-y-0" : "space-y-0.5")}>
          {/* Mono SKU */}
          <p className={cn(
            "font-mono font-[600] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))] tracking-tight",
            compact ? "text-[11px]" : "text-[13px]",
          )}>
            {group.sku}
          </p>
          {/* Property name / ERP description */}
          <p className={cn(
            "font-[800] text-[var(--pd-fg,hsl(var(--foreground)))] leading-tight",
            !split && "truncate",
            compact ? "text-[15px]" : "text-[19px]",
          )}>
            {itemDescription ?? group.sku}
          </p>
          {/* WfTag + Category · Stage */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {wfStatus && wfStatus !== "other" && (
              <span className="rounded bg-[hsl(var(--muted))] px-1.5 py-0.5 text-[11px] font-medium capitalize text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
                {wfStatus.replace(/_/g, " ")}
              </span>
            )}
            {titleSubline && (
              <span className="text-[12.5px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
                {titleSubline}
              </span>
            )}
          </div>
        </div>
        {/* AI tag + checkout bar */}
        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          <CheckoutBar assetId={detailAsset?.id} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={handleAiTag}
                disabled={aiTagging || !detailAsset?.thumbnail_url}
              >
                {aiTagging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {aiTagging ? "Re-tagging…" : !detailAsset?.thumbnail_url ? "No thumbnail — cannot re-tag" : "Re-tag with AI"}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  );
}
