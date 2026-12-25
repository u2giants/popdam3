import OlderCopiesSection from "@/components/library/OlderCopiesSection";
import type { StyleGroupDetail } from "./useStyleGroupDetail";

interface OlderCopiesListProps extends Pick<StyleGroupDetail, "orderedAssets" | "detailAsset"> {
  filesTabActive: boolean;
  searchedFiles: ReadonlySet<string>;
  onSearchStart: (assetId: string) => void;
}

/** Keeps searches and restores mounted when the admin views another file. */
export function OlderCopiesList({ filesTabActive, searchedFiles, onSearchStart, orderedAssets, detailAsset }: OlderCopiesListProps) {
  return (
    <>
      {orderedAssets.map(asset => {
        const visible = filesTabActive && asset.id === detailAsset?.id;
        if (!visible && !searchedFiles.has(asset.id)) return null;
        return (
          <div key={asset.id} hidden={!visible} className="px-3 pb-3">
            <OlderCopiesSection
              assetId={asset.id}
              relativePath={asset.relative_path}
              fileSize={asset.file_size}
              modifiedAt={asset.modified_at}
              onSearchStart={() => onSearchStart(asset.id)}
            />
          </div>
        );
      })}
    </>
  );
}
