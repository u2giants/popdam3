import { format } from "date-fns";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface ActivityTabProps extends Pick<StyleGroupDetail, "detailAsset"> {
  group: StyleGroup;
}

export function ActivityTab({ group, detailAsset }: ActivityTabProps) {
  return (
    <div className="p-4">
      {/* Vertical timeline */}
      <ol className="relative max-w-2xl border-l border-[var(--pd-border,hsl(var(--border)))] ml-3 space-y-5">

        {/* Creation event */}
        <li className="ml-4">
          <div className="absolute -left-[9px] mt-0.5 h-4 w-4 rounded-full border-2 border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))] flex items-center justify-center">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--pd-accent,hsl(var(--primary)))]" />
          </div>
          <p className="text-[12px] font-semibold text-[var(--pd-fg,hsl(var(--foreground)))]">Group created</p>
          {detailAsset?.ingested_at && (
            <p className="text-[11px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
              {format(new Date(detailAsset.ingested_at), "MMM d, yyyy 'at' HH:mm")}
            </p>
          )}
          <p className="text-[11px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
            {group.asset_count} file{group.asset_count !== 1 ? "s" : ""} ingested
          </p>
        </li>

        {/* Last scanned */}
        {detailAsset?.last_seen_at && (
          <li className="ml-4">
            <div className="absolute -left-[9px] mt-0.5 h-4 w-4 rounded-full border-2 border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))] flex items-center justify-center">
              <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" />
            </div>
            <p className="text-[12px] font-semibold text-[var(--pd-fg,hsl(var(--foreground)))]">Auto-sync</p>
            <p className="text-[11px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
              Last seen {format(new Date(detailAsset.last_seen_at), "MMM d, yyyy 'at' HH:mm")}
            </p>
          </li>
        )}

        {/* Stage moves — shown if stage is set */}
        {group.stage && (
          <li className="ml-4">
            <div className="absolute -left-[9px] mt-0.5 h-4 w-4 rounded-full border-2 border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))] flex items-center justify-center">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-400" />
            </div>
            <p className="text-[12px] font-semibold text-[var(--pd-fg,hsl(var(--foreground)))]">Stage: {group.stage}</p>
            <p className="text-[11px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
              Current workflow stage
            </p>
          </li>
        )}

        {/* AI tagged */}
        {(detailAsset as any)?.ai_tagged_at && (
          <li className="ml-4">
            <div className="absolute -left-[9px] mt-0.5 h-4 w-4 rounded-full border-2 border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))] flex items-center justify-center">
              <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
            </div>
            <p className="text-[12px] font-semibold text-[var(--pd-fg,hsl(var(--foreground)))]">AI tagged</p>
            <p className="text-[11px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
              {format(new Date((detailAsset as any).ai_tagged_at), "MMM d, yyyy 'at' HH:mm")}
              {(detailAsset as any).ai_model ? ` · ${(detailAsset as any).ai_model.split("/").pop()}` : ""}
            </p>
          </li>
        )}

        {/* File modified */}
        {detailAsset?.modified_at && (
          <li className="ml-4">
            <div className="absolute -left-[9px] mt-0.5 h-4 w-4 rounded-full border-2 border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))] flex items-center justify-center">
              <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/40" />
            </div>
            <p className="text-[12px] font-semibold text-[var(--pd-fg,hsl(var(--foreground)))]">File modified</p>
            <p className="text-[11px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
              {format(new Date(detailAsset.modified_at), "MMM d, yyyy 'at' HH:mm")}
            </p>
          </li>
        )}
      </ol>
    </div>
  );
}
