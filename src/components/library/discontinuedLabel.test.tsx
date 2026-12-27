import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AssetListView from "@/components/library/AssetListView";
import { FilesTab } from "@/components/library/style-group-detail/FilesTab";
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

afterEach(cleanup);

function expectOneDiscontinuedLabel() {
  expect(screen.getAllByText("Discontinued")).toHaveLength(1);
  expect(screen.queryByText(/current version|superseded/i)).not.toBeInTheDocument();
}

describe("Discontinued label (#2109)", () => {
  it("marks only the discontinued file in the Library list", () => {
    render(<AssetListView assets={files} selectedIds={new Set()} onSelect={() => {}} isLoading={false} />);
    expectOneDiscontinuedLabel();
  });

  it("marks only the discontinued file in a Style Group's file list", () => {
    render(
      <TooltipProvider>
        <FilesTab
          filesGrid={false}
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
    expectOneDiscontinuedLabel();
  });
});
