import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AssetListView from "@/components/library/AssetListView";
import { FilesTab } from "@/components/library/style-group-detail/FilesTab";
import type { SupersededLabels } from "@/hooks/useSupersededLabels";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Asset } from "@/types/assets";

// `satisfies` makes the type check fail here when one of these columns is renamed or removed.
const file = {
  id: "a1",
  filename: "Front.ai",
  relative_path: "folder/Front.ai",
  file_type: "ai",
  file_size: 1024,
  modified_at: "2026-10-26T00:00:00Z",
  workflow_status: "product_ideas",
} satisfies Partial<Asset>;
const files = [file, { ...file, id: "a2", workflow_status: "discontinued" }] as Asset[];
const noLabels: SupersededLabels = new Map();
const firstSuperseded: SupersededLabels = new Map([
  ["a1", { superseded: true, reason: "folder", newerAssetId: null, corrected: false }],
]);

afterEach(cleanup);

/** "Superseded" shows only on a file in the map (#2748); "Current version" never does. */
function expectOneDiscontinuedLabel(labels: SupersededLabels) {
  expect(screen.getAllByText("Discontinued")).toHaveLength(1);
  expect(screen.queryAllByText("Superseded")).toHaveLength(labels.size);
  expect(screen.queryByText(/current version/i)).not.toBeInTheDocument();
}

describe("Discontinued label (#2109)", () => {
  it.each([noLabels, firstSuperseded])("marks only the discontinued file in the Library list", (labels) => {
    render(<AssetListView assets={files} selectedIds={new Set()} onSelect={() => {}} isLoading={false} supersededLabels={labels} />);
    expectOneDiscontinuedLabel(labels);
  });

  it.each([noLabels, firstSuperseded])("marks only the discontinued file in a Style Group's file list", (labels) => {
    render(
      <TooltipProvider>
        <FilesTab
          filesGrid={false}
          supersededLabels={labels}
          assetsLoading={false}
          orderedAssets={files}
          localPrimaryId={null}
          thumbStrip={[]}
          detailAsset={files[0]}
          nasConfig={undefined}
          setSelectedAssetId={vi.fn()}
          setCarouselIndex={vi.fn()}
          setCover={{ mutate: vi.fn(), isPending: false } as never}
          handleAssetCheckout={vi.fn()}
          handleOpenAssetFolder={vi.fn()}
          handleCopyPath={vi.fn()}
        />
      </TooltipProvider>,
    );
    expectOneDiscontinuedLabel(labels);
  });
});
