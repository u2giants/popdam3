import { Loader2, Tag } from "lucide-react";
import { ScopedTagSections } from "@/components/library/ScopedTagSections";
import { Button } from "@/components/ui/button";
import type { Asset } from "@/types/assets";
import { SectionLabel } from "./parts";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface TagsSectionProps extends Pick<StyleGroupDetail,
  | "effective" | "effectiveLoading" | "tagBusy" | "handleTagAction" | "syncingTags" |
  "handleRefreshGroupMetadata"
> {
  detailAsset: Asset;
  isAdmin: boolean;
}

/** Style Group facts and this file's own facts, kept apart. */
export function TagsSection({
  detailAsset, isAdmin, effective, effectiveLoading, tagBusy, handleTagAction, syncingTags,
  handleRefreshGroupMetadata,
}: TagsSectionProps) {
  return (
    <div>
      <SectionLabel><span className="flex items-center gap-1.5"><Tag className="h-3 w-3" /> Tags</span></SectionLabel>
      {effectiveLoading && <span className="text-[12px] text-muted-foreground/50">Loading tags…</span>}
      {effective && (
        <ScopedTagSections
          groupTags={effective.groupTags}
          groupCandidates={effective.groupCandidates}
          assetTags={effective.assetTags}
          assetCandidates={effective.assetCandidates}
          rejected={effective.rejected}
          hasStyleGroup
          editing
          busy={tagBusy}
          onAction={handleTagAction}
          canReview={isAdmin}
          canEditGroup={isAdmin}
          visualAnalysisUnavailable={!detailAsset.thumbnail_url && effective.assetTags.length === 0}
        />
      )}
      <Button
        variant="outline"
        size="sm"
        className="h-7 text-xs w-full mt-2"
        onClick={handleRefreshGroupMetadata}
        disabled={syncingTags}
        title="Updates this group's shared product facts and search entry. Individual file tags are left alone."
      >
        {syncingTags ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Tag className="h-3 w-3 mr-1" />}
        Refresh Group Metadata
      </Button>
    </div>
  );
}
