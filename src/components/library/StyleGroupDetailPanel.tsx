import { useMemo, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import { useCompactChrome } from "@/hooks/use-compact-chrome";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useSupersededLabels } from "@/hooks/useSupersededLabels";
import { ActivityTab } from "./style-group-detail/ActivityTab";
import { FilesTab } from "./style-group-detail/FilesTab";
import { Footer } from "./style-group-detail/Footer";
import { Hero } from "./style-group-detail/Hero";
import { OlderCopiesList } from "./style-group-detail/OlderCopiesList";
import { OverviewTab } from "./style-group-detail/OverviewTab";
import { Lightbox } from "./style-group-detail/parts";
import { TabBar, type Tab } from "./style-group-detail/TabBar";
import { ThumbnailStrip } from "./style-group-detail/ThumbnailStrip";
import { TitleBlock } from "./style-group-detail/TitleBlock";
import { useStyleGroupDetail } from "./style-group-detail/useStyleGroupDetail";

interface StyleGroupDetailPanelProps {
  group: StyleGroup;
  onClose: () => void;
  /** Panel width in px (driven by the drag-to-resize handle). */
  width?: number;
}

/** At or above this width the panel splits: preview on the left, tabs on the right. */
const SPLIT_THRESHOLD = 720;

/* ── Main component ───────────────────────────────────────── */

export default function StyleGroupDetailPanel({ group, onClose, width = 408 }: StyleGroupDetailPanelProps) {
  const split = width >= SPLIT_THRESHOLD;
  const leftWidth = split ? Math.min(440, Math.max(300, Math.round(width * 0.38))) : 0;
  // Width available to tab content, used to pick how many columns it flows into.
  const contentWidth = split ? width - leftWidth : width;
  const contentCols = contentWidth >= 520 ? 2 : 1;
  const filesGrid = contentWidth >= 600;
  const compact = useCompactChrome();
  const { isAdmin } = useIsAdmin();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [searchedFiles, setSearchedFiles] = useState<ReadonlySet<string>>(new Set());
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const detail = useStyleGroupDetail(group);
  // Only the files list shows labels, so nothing is asked before it is open.
  const labelledIds = useMemo(
    () => (activeTab === "files" ? (detail.groupAssets ?? []).map((asset) => asset.id) : []),
    [activeTab, detail.groupAssets],
  );
  const { labels: supersededLabels } = useSupersededLabels(labelledIds);

  const heroEl = (
    <Hero
      group={group}
      split={split}
      compact={compact}
      setLightboxUrl={setLightboxUrl}
      onClose={onClose}
      displayThumbnail={detail.displayThumbnail}
      thumbStrip={detail.thumbStrip}
      carouselIndex={detail.carouselIndex}
      setCarouselIndex={detail.setCarouselIndex}
      setSelectedAssetId={detail.setSelectedAssetId}
      openMockupTool={detail.openMockupTool}
    />
  );
  const thumbsEl = (
    <ThumbnailStrip
      split={split}
      compact={compact}
      thumbStrip={detail.thumbStrip}
      detailAsset={detail.detailAsset}
      localPrimaryId={detail.localPrimaryId}
      setCarouselIndex={detail.setCarouselIndex}
      setSelectedAssetId={detail.setSelectedAssetId}
    />
  );
  const titleEl = (
    <TitleBlock
      group={group}
      split={split}
      compact={compact}
      itemDescription={detail.itemDescription}
      detailAsset={detail.detailAsset}
      aiTagging={detail.aiTagging}
      handleAiTag={detail.handleAiTag}
    />
  );
  const tabsEl = (
    <TabBar
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      split={split}
      compact={compact}
      onClose={onClose}
      groupAssets={detail.groupAssets}
    />
  );
  const contentEl = (
    <div className="flex-1 overflow-y-auto">
      {activeTab === "overview" && (
        <OverviewTab
          group={group}
          contentCols={contentCols}
          isAdmin={isAdmin}
          detailAsset={detail.detailAsset}
          isLegacyGroup={detail.isLegacyGroup}
          updateAsset={detail.updateAsset}
          nasConfig={detail.nasConfig}
          paths={detail.paths}
          handleCopyPath={detail.handleCopyPath}
          effective={detail.effective}
          effectiveLoading={detail.effectiveLoading}
          tagBusy={detail.tagBusy}
          handleTagAction={detail.handleTagAction}
          syncingTags={detail.syncingTags}
          handleRefreshGroupMetadata={detail.handleRefreshGroupMetadata}
          aiTagging={detail.aiTagging}
          handleAiTag={detail.handleAiTag}
          productionOrders={detail.productionOrders}
          productionOrdersFailed={detail.productionOrdersFailed}
          productionOrdersPending={detail.productionOrdersPending}
          refetchProductionOrders={detail.refetchProductionOrders}
          sourceFiles={detail.sourceFiles}
          sourceFilesFailed={detail.sourceFilesFailed}
          sourceFilesPending={detail.sourceFilesPending}
          styleGuideLinks={detail.styleGuideLinks}
          styleGuideLinksFailed={detail.styleGuideLinksFailed}
          styleGuideLinksPending={detail.styleGuideLinksPending}
          handleImagesIngested={detail.handleImagesIngested}
        />
      )}
      {activeTab === "files" && (
        <FilesTab
          filesGrid={filesGrid}
          supersededLabels={supersededLabels}
          assetsLoading={detail.assetsLoading}
          orderedAssets={detail.orderedAssets}
          localPrimaryId={detail.localPrimaryId}
          thumbStrip={detail.thumbStrip}
          detailAsset={detail.detailAsset}
          nasConfig={detail.nasConfig}
          setSelectedAssetId={detail.setSelectedAssetId}
          setCarouselIndex={detail.setCarouselIndex}
          setCover={detail.setCover}
          handleAssetCheckout={detail.handleAssetCheckout}
          handleOpenAssetFolder={detail.handleOpenAssetFolder}
          handleCopyPath={detail.handleCopyPath}
        />
      )}
      {isAdmin && (
        <OlderCopiesList
          filesTabActive={activeTab === "files"}
          searchedFiles={searchedFiles}
          onSearchStart={(assetId) => setSearchedFiles((previous) => new Set(previous).add(assetId))}
          orderedAssets={detail.orderedAssets}
          detailAsset={detail.detailAsset}
        />
      )}
      {activeTab === "activity" && <ActivityTab group={group} detailAsset={detail.detailAsset} />}
    </div>
  );
  const footerEl = (
    <Footer
      groupAssets={detail.groupAssets}
      detailAsset={detail.detailAsset}
      nasConfig={detail.nasConfig}
      handleDownloadAll={detail.handleDownloadAll}
      handleOpenAssetFolder={detail.handleOpenAssetFolder}
    />
  );

  return (
    <TooltipProvider>
      {/* Panel container */}
      <div
        className="flex flex-col overflow-hidden border-l border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))]"
        style={{
          width,
          height: "100%",
          // Slide-in animation via CSS custom property + inline style for compat
        }}
      >
        <style>{`
          @media (prefers-reduced-motion: no-preference) {
            .sgdp-panel {
              animation: sgdp-slide-in 0.26s cubic-bezier(.22,.61,.36,1) both;
            }
            @keyframes sgdp-slide-in {
              from { transform: translateX(100%); }
              to   { transform: translateX(0); }
            }
          }
        `}</style>
        <div className="sgdp-panel flex h-full overflow-hidden">
          {split ? (
            <>
              {/* Left: preview, title and actions stay in view while the right side scrolls */}
              <aside
                className="flex shrink-0 flex-col overflow-hidden border-r border-[var(--pd-border,hsl(var(--border)))]"
                style={{ width: leftWidth }}
              >
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {heroEl}
                  {thumbsEl}
                  {titleEl}
                </div>
                {footerEl}
              </aside>
              <div className="flex min-w-0 flex-1 flex-col">
                {tabsEl}
                {contentEl}
              </div>
            </>
          ) : (
            <div className="flex min-w-0 flex-1 flex-col">
              {heroEl}
              {thumbsEl}
              {titleEl}
              {tabsEl}
              {contentEl}
              {footerEl}
            </div>
          )}
        </div>
      </div>

      {/* Lightbox */}
      {lightboxUrl && (
        <Lightbox url={lightboxUrl} alt={group.sku} onClose={() => setLightboxUrl(null)} />
      )}
    </TooltipProvider>
  );
}
