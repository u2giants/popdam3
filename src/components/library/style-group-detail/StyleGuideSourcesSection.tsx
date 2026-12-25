import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { SectionLabel } from "./parts";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

const MATCH_METHOD_LABELS: Record<string, string> = {
  filename_exact: "portal file match",
  filename_normalized: "portal file match (normalized name)",
  sheet_declared: "declared on licensing sheet",
  sheet_label_match: "sheet label matched to a portal guide",
};

function matchMethodLabel(method: string): string {
  return MATCH_METHOD_LABELS[method] ?? method;
}

interface StyleGuideSourcesSectionProps extends Pick<StyleGroupDetail,
  | "sourceFiles" | "sourceFilesFailed" | "sourceFilesPending" | "styleGuideLinks" |
  "styleGuideLinksFailed" | "styleGuideLinksPending"
> {
  group: StyleGroup;
}

export function StyleGuideSourcesSection({
  group, sourceFiles, sourceFilesFailed, sourceFilesPending, styleGuideLinks, styleGuideLinksFailed,
  styleGuideLinksPending,
}: StyleGuideSourcesSectionProps) {
  return (
    <div>
      <SectionLabel>
        <span className="flex items-center gap-1.5"><FileText className="h-3 w-3" /> Style Guide Sources</span>
      </SectionLabel>
      {sourceFilesFailed || styleGuideLinksFailed ? (
        <p role="alert" className="text-[12px] text-destructive">Style guide sources unavailable</p>
      ) : group.sku && (sourceFilesPending || styleGuideLinksPending) ? (
        <p className="text-[12px] text-muted-foreground/50">Loading style guide sources…</p>
      ) : !sourceFiles?.length && !styleGuideLinks?.length ? (
        <p className="text-[12px] text-muted-foreground/50">No source-art files or style guides recorded for this SKU</p>
      ) : (
        <div className="space-y-3">
          {sourceFiles && sourceFiles.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground/50">Source art files</p>
              {sourceFiles.map((row) => (
                <div key={row.id} className="text-[12px] font-mono text-muted-foreground/70 break-all">
                  {row.file_name}
                </div>
              ))}
            </div>
          )}
          {styleGuideLinks && styleGuideLinks.length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground/50">Licensor style guides</p>
              {styleGuideLinks.map((row) => {
                const ambiguous = row.matched_asset_count > 1;
                return (
                  <div key={row.id} className="text-[12px]">
                    <p className="text-foreground font-medium break-all">{row.style_guide_label}</p>
                    <p className="text-muted-foreground/70 mt-0.5">
                      {[row.source_system, matchMethodLabel(row.match_method), row.file_name ? `via ${row.file_name}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {(ambiguous || row.match_confidence < 1) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {ambiguous && (
                          <Badge variant="outline" className="text-[10px] h-4 text-muted-foreground/60">
                            ambiguous — {row.matched_asset_count} portal matches
                          </Badge>
                        )}
                        {row.match_confidence < 1 && (
                          <Badge variant="outline" className="text-[10px] h-4 text-muted-foreground/60">
                            {Math.round(row.match_confidence * 100)}% confidence
                          </Badge>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
