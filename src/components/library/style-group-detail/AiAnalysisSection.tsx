import { format } from "date-fns";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Asset } from "@/types/assets";
import { SectionLabel } from "./parts";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface AiAnalysisSectionProps extends Pick<StyleGroupDetail, "aiTagging" | "handleAiTag"> {
  detailAsset: Asset;
}

/** AI analysis of this file only. */
export function AiAnalysisSection({ detailAsset, aiTagging, handleAiTag }: AiAnalysisSectionProps) {
  return (
    <div>
      <SectionLabel>
        <span
          className="flex items-center gap-1.5"
          title={(detailAsset as any).ai_model ? `Model: ${(detailAsset as any).ai_model}${(detailAsset as any).ai_tagged_at ? ` · Tagged ${format(new Date((detailAsset as any).ai_tagged_at), "MMM d, yyyy HH:mm")}` : ""}` : undefined}
        >
          <Sparkles className="h-3 w-3" /> AI Analysis · This file
          {(detailAsset as any).ai_model && (
            <span className="normal-case font-normal tracking-normal text-[10px] truncate max-w-[120px]" title={(detailAsset as any).ai_model}>
              {(detailAsset as any).ai_model.split("/").pop()}
            </span>
          )}
        </span>
      </SectionLabel>
      {detailAsset.ai_description ? (
        <div className="space-y-2">
          <div>
            <p className="text-[10px] uppercase text-muted-foreground tracking-wider mb-0.5">Description</p>
            <p className="text-[12px] text-foreground/80 leading-relaxed">{detailAsset.ai_description}</p>
          </div>
          {detailAsset.scene_description && (
            <div>
              <p className="text-[10px] uppercase text-muted-foreground tracking-wider mb-0.5">Scene</p>
              <p className="text-[12px] text-foreground/80 leading-relaxed">{detailAsset.scene_description}</p>
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-6 text-[10px] gap-1"
            onClick={handleAiTag}
            disabled={aiTagging || !detailAsset.thumbnail_url}
          >
            {aiTagging ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            {aiTagging ? "Re-tagging…" : "Re-tag"}
          </Button>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-border p-3 text-center space-y-2">
          <p className="text-[12px] text-muted-foreground">No AI analysis yet</p>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={handleAiTag}
            disabled={aiTagging || !detailAsset.thumbnail_url}
          >
            {aiTagging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {aiTagging ? "Generating…" : "Generate AI Description"}
          </Button>
          {!detailAsset.thumbnail_url && (
            <p className="text-[10px] text-muted-foreground/60">Requires a thumbnail first</p>
          )}
        </div>
      )}
    </div>
  );
}
