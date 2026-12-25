import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

export type Tab = "overview" | "files" | "activity";

interface TabBarProps extends Pick<StyleGroupDetail, "groupAssets"> {
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  split: boolean;
  compact: boolean;
  onClose: () => void;
}

/** Sticky tabs; in the split layout they also hold the close button. */
export function TabBar({ activeTab, setActiveTab, split, compact, onClose, groupAssets }: TabBarProps) {
  return (
    <div className="flex-shrink-0 sticky top-0 z-10 border-b border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))]/80 backdrop-blur-md">
      <div className="flex items-center">
        {(["overview", "files", "activity"] as Tab[]).map((tab) => {
          const label =
            tab === "overview" ? "Overview" :
            tab === "files" ? `Files${groupAssets ? ` · ${groupAssets.length}` : ""}` :
            "Activity";
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "text-[13px] transition-colors relative whitespace-nowrap",
                compact ? "px-3 py-1.5" : "px-4 py-2.5",
                isActive
                  ? "font-[600] text-[var(--pd-fg,hsl(var(--foreground)))]"
                  : "font-[400] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))] hover:text-[var(--pd-fg,hsl(var(--foreground)))]"
              )}
            >
              {label}
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--pd-accent,hsl(var(--primary)))] rounded-full" />
              )}
            </button>
          );
        })}
        {split && (
          <button
            className="ml-auto mr-2 h-7 w-7 rounded-full flex items-center justify-center text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))] hover:bg-[hsl(var(--muted))] hover:text-[var(--pd-fg,hsl(var(--foreground)))] transition-colors"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
