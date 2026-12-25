import { Copy, FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getOpenFolderUri } from "@/lib/open-folder";
import type { Asset } from "@/types/assets";
import { SectionLabel } from "./parts";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface LocationSectionProps extends Pick<StyleGroupDetail, "nasConfig" | "paths" | "handleCopyPath"> {
  detailAsset: Asset;
}

export function LocationSection({ detailAsset, nasConfig, paths, handleCopyPath }: LocationSectionProps) {
  return (
    <div>
      <SectionLabel>Location</SectionLabel>
      <div className="rounded-lg border border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface-2,hsl(var(--muted)/0.3))] p-2.5">
        <p
          className="font-mono text-[11.5px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]"
          style={{ wordBreak: "break-all" }}
        >
          {detailAsset.relative_path}
        </p>
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {nasConfig && (
          <Button variant="outline" size="sm" className="gap-1.5 text-xs h-7 w-full" asChild>
            <a
              href={getOpenFolderUri(detailAsset.relative_path, nasConfig) ?? "#"}
              onClick={(e) => {
                if (!getOpenFolderUri(detailAsset.relative_path, nasConfig)) {
                  e.preventDefault();
                  toast.error("Cannot open folder", { description: "Set your Synology Drive root in Settings → Path Tester if using remote mode." });
                }
              }}
            >
              <FolderOpen className="h-3 w-3" />
              Open Containing Folder
            </a>
          </Button>
        )}
        {paths && (
          <div className="space-y-1.5 mt-1">
            <div className="group flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-[10px] uppercase text-muted-foreground tracking-wider">UNC (hostname)</p>
                <p className="text-[11.5px] font-mono break-all text-foreground/80 mt-0.5">{paths.uncHost}</p>
              </div>
              <Button
                variant="ghost" size="icon"
                className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity mt-3"
                onClick={() => handleCopyPath(paths.uncHost, "UNC path")}
              >
                <Copy className="h-3 w-3" />
              </Button>
            </div>
            <div className="group flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-[10px] uppercase text-muted-foreground tracking-wider">UNC (IP)</p>
                <p className="text-[11.5px] font-mono break-all text-foreground/80 mt-0.5">{paths.uncIp}</p>
              </div>
              <Button
                variant="ghost" size="icon"
                className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity mt-3"
                onClick={() => handleCopyPath(paths.uncIp, "UNC IP path")}
              >
                <Copy className="h-3 w-3" />
              </Button>
            </div>
            {paths.remote && (
              <div className="group flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] uppercase text-muted-foreground tracking-wider">Synology Drive</p>
                  <p className="text-[11.5px] font-mono break-all text-foreground/80 mt-0.5">{paths.remote}</p>
                </div>
                <Button
                  variant="ghost" size="icon"
                  className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity mt-3"
                  onClick={() => handleCopyPath(paths.remote!, "Synology Drive path")}
                >
                  <Copy className="h-3 w-3" />
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
