import { useNasConfig } from "@/hooks/useNasConfig";
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import type { Asset } from "@/types/assets";
import { getAssetDisplayName, getPathDisplayModes, getUserSyncRoot } from "@/lib/path-utils";
import { getOpenFolderUri, buildOpenFolderUri, getPreferredPathMode } from "@/lib/open-folder";
import { formatFilename } from "@/lib/format-filename";
import { buildMockupUrl, pickMockupRoute, type MockupUrlOptions } from "@/lib/mockup-tool";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { toast } from "sonner";
import { useEffectiveAssetTags } from "@/hooks/useEffectiveAssetTags";
import { ScopedTagSections } from "@/components/library/ScopedTagSections";
import { X, Copy, Star, Loader2, ChevronLeft, ChevronRight, Sparkles, Clock, HardDrive, Tag, FileText, FolderOpen, Download, ClipboardList, Share2, Layers, Box } from "lucide-react";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import CheckoutBar from "@/components/library/CheckoutBar";
import OlderCopiesSection from "@/components/library/OlderCopiesSection";
import { cn } from "@/lib/utils";
import { useCompactChrome } from "@/hooks/use-compact-chrome";
import { isLegacyErpItem } from "@/lib/canonical-erp-items";
import { Constants } from "@/integrations/supabase/types";
import { useAdminApi } from "@/hooks/useAdminApi";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { useScopedTagMutation } from "@/hooks/useScopedTagMutation";
import { useSingleAssetTagging } from "@/hooks/useSingleAssetTagging";
import { CopyInlineButton, formatSize, formatDateValue, Lightbox, SectionLabel, RichProductDetails, DlRow, fileTypeTileClass } from "./style-group-detail/parts";
import { FindAlternativeImages } from "./style-group-detail/FindAlternativeImages";
import { fetchStyleProductionOrders } from "@/lib/productionOrders";

interface StyleGroupDetailPanelProps {
  group: StyleGroup;
  onClose: () => void;
  /** Panel width in px (driven by the drag-to-resize handle). */
  width?: number;
}

/** At or above this width the panel splits: preview on the left, tabs on the right. */
const SPLIT_THRESHOLD = 720;

const MATCH_METHOD_LABELS: Record<string, string> = {
  filename_exact: "portal file match",
  filename_normalized: "portal file match (normalized name)",
  sheet_declared: "declared on licensing sheet",
  sheet_label_match: "sheet label matched to a portal guide",
};

function matchMethodLabel(method: string): string {
  return MATCH_METHOD_LABELS[method] ?? method;
}

/* ── Tab type ─────────────────────────────────────────────── */
type Tab = "overview" | "files" | "activity";

/* ── Hue-based gradient for placeholder hero ─────────────── */
function skuToHue(sku: string): number {
  let h = 0;
  for (let i = 0; i < sku.length; i++) h = (h * 31 + sku.charCodeAt(i)) & 0xffffff;
  return h % 360;
}

/* ── Main component ───────────────────────────────────────── */

export default function StyleGroupDetailPanel({ group, onClose, width = 408 }: StyleGroupDetailPanelProps) {
  const split = width >= SPLIT_THRESHOLD;
  const leftWidth = split ? Math.min(440, Math.max(300, Math.round(width * 0.38))) : 0;
  // Width available to tab content, used to pick how many columns it flows into.
  const contentWidth = split ? width - leftWidth : width;
  const contentCols = contentWidth >= 520 ? 2 : 1;
  const filesGrid = contentWidth >= 600;
  const compact = useCompactChrome();
  const queryClient = useQueryClient();
  const { call: adminApi } = useAdminApi();
  const { isAdmin } = useIsAdmin();
  const [localPrimaryId, setLocalPrimaryId] = useState<string | null>(group.primary_asset_id);
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [searchedFiles, setSearchedFiles] = useState<ReadonlySet<string>>(new Set());
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [syncingTags, setSyncingTags] = useState(false);

  // Keep localPrimaryId in sync when the group prop changes
  useEffect(() => {
    setLocalPrimaryId(group.primary_asset_id);
  }, [group.primary_asset_id]);

  const { data: erpItemData } = useQuery({
    queryKey: ["erp-item-data", group.sku, group.division_code],
    queryFn: async () => {
      let query = (supabase as any)
        .schema("api")
        .from("plm_item_list")
        .select("erp_updated_at, item_description")
        .eq("style_number", group.sku)
        .order("division_code", { ascending: true })
        .limit(2);
      if (group.division_code) query = query.eq("division_code", group.division_code);
      const { data, error } = await query;
      if (error) throw error;
      return data?.length === 1 ? data[0] : null;
    },
    staleTime: 5 * 60 * 1000,
  });

  const isLegacyGroup = isLegacyErpItem(erpItemData?.erp_updated_at);
  const erpDescription = erpItemData?.item_description ?? null;
  const itemDescription = group.item_description ?? erpDescription;

  const { data: groupAssets, isLoading: assetsLoading } = useQuery({
    queryKey: ["style-group-assets", group.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("assets")
        .select("*")
        .eq("style_group_id", group.id)
        .eq("is_deleted", false)
        .order("filename");
      if (error) throw error;
      return (data ?? []) as Asset[];
    },
  });

  const nasConfig = useNasConfig();

  const { data: sourceFiles, isError: sourceFilesFailed, isPending: sourceFilesPending } = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["sku-files-used", group.sku],
    enabled: !!group.sku && group.is_licensed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sku_files_used")
        .select("id, file_name")
        .eq("sku", group.sku)
        .order("file_name");
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 2 * 60 * 1000,
  });

  const { data: styleGuideLinks, isError: styleGuideLinksFailed, isPending: styleGuideLinksPending } = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["sku-style-guide-links", group.sku],
    enabled: !!group.sku && group.is_licensed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sku_style_guide_links")
        .select("id, file_name, source_system, style_guide_label, match_method, match_confidence, matched_asset_count")
        .eq("sku", group.sku)
        .order("match_confidence", { ascending: false })
        .order("style_guide_label");
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 2 * 60 * 1000,
  });

  const {
    data: productionOrders,
    isError: productionOrdersFailed,
    isPending: productionOrdersPending,
    refetch: refetchProductionOrders,
  } = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["style-prod-orders", group.sku],
    enabled: !!group.sku,
    queryFn: () => fetchStyleProductionOrders(group.sku),
    staleTime: 2 * 60 * 1000,
  });

  // Cover image always first, in both the Files list and the carousel
  const orderedAssets = [...(groupAssets ?? [])].sort(
    (a, b) => Number(b.id === localPrimaryId) - Number(a.id === localPrimaryId),
  );

  // Thumbnailed assets for the carousel
  const thumbStrip = orderedAssets.filter((a) => !!a.thumbnail_url);

  useEffect(() => {
    if (thumbStrip.length > 0 && carouselIndex >= thumbStrip.length) {
      setCarouselIndex(thumbStrip.length - 1);
    }
  }, [thumbStrip.length, carouselIndex]);

  useEffect(() => {
    if (!selectedAssetId) return;
    const idx = thumbStrip.findIndex((a) => a.id === selectedAssetId);
    if (idx >= 0) setCarouselIndex(idx);
  }, [selectedAssetId, thumbStrip]);

  const currentThumbAsset = thumbStrip[carouselIndex] ?? null;
  const selectedFile = selectedAssetId ? orderedAssets.find(asset => asset.id === selectedAssetId) : null;
  const detailAsset = selectedFile ?? currentThumbAsset ?? orderedAssets[0] ?? null;
  const displayThumbnail = selectedFile ? selectedFile.thumbnail_url : currentThumbAsset?.thumbnail_url ?? group.thumbnail_url;

  // Product mockup: the product route comes from the item's own descriptions
  // (lenticular > shadowbox > clock > framed > canvas > …; see mockup-tool.ts).
  // Lenticular needs two pictures: when the current asset's PDF rendered two
  // pages, window A = page-1 render and window B = page-2 render (thumbnail as
  // the fallback art); otherwise A = the current thumbnail and B = the next
  // thumbnail in the carousel.
  const openMockupTool = () => {
    if (!displayThumbnail) return;
    const route = pickMockupRoute([
      group.item_short_description,
      group.cover_description,
      itemDescription,
    ]);
    const name = currentThumbAsset ? getAssetDisplayName(currentThumbAsset) : group.sku;
    let opts: MockupUrlOptions = { art: displayThumbnail, name, route };
    if (route === "lenticular") {
      if (currentThumbAsset?.pdf_page2_url) {
        opts = {
          art: `/spaces/pdf-pages/${currentThumbAsset.id}_p1.jpg`,
          name,
          artB: currentThumbAsset.pdf_page2_url,
          fallback: displayThumbnail,
          route,
        };
      } else {
        const others = thumbStrip.filter((a) => a.id !== currentThumbAsset?.id);
        const pictureB = others.length ? others[carouselIndex % others.length] : null;
        opts = {
          art: displayThumbnail,
          name,
          artB: pictureB?.thumbnail_url ?? null,
          nameB: pictureB ? getAssetDisplayName(pictureB) : null,
          route,
        };
      }
    }
    const win = window.open(buildMockupUrl(opts), "_blank", "noopener");
    if (!win) toast.error("The mockup tool could not be opened — allow pop-ups for this site.");
  };

  const paths = nasConfig && detailAsset
    ? getPathDisplayModes(detailAsset.relative_path, nasConfig, getUserSyncRoot())
    : null;

  // Set cover mutation
  const setCover = useMutation({
    mutationFn: async (assetId: string) => {
      const { error } = await supabase.rpc("set_style_group_cover", {
        p_group_id: group.id,
        p_asset_id: assetId,
      });
      if (error) throw error;
    },
    onSuccess: (_data, assetId) => {
      setLocalPrimaryId(assetId);
      queryClient.invalidateQueries({ queryKey: ["style-groups"] });
      queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
      toast("Cover image updated");
    },
    onError: (e) => {
      toast.error("Failed to update cover", { description: (e as Error).message });
    },
  });

  // Update asset mutation
  const updateAsset = useMutation({
    mutationFn: async (updates: Record<string, unknown>) => {
      if (!detailAsset) return;
      const { data, error } = await supabase.from("assets").update(updates).eq("id", detailAsset.id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Update was blocked — you may not have permission to edit this asset");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
      queryClient.invalidateQueries({ queryKey: ["style-groups"] });
      toast("Updated");
    },
    onError: (e) => {
      toast.error("Update failed", { description: (e as Error).message });
    },
  });

  // AI Tag
  const { aiTagging, run: tagSingleAsset } = useSingleAssetTagging(() => {
    queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
  });
  const handleAiTag = () => {
    if (detailAsset) return tagSingleAsset(detailAsset.id);
  };

  // ── Scoped metadata for the selected file ────────────────────────────
  // Both detail panels now write through the SAME normalized contract. This
  // panel used to mutate assets.tags directly, which bypassed provenance and
  // could silently overwrite a manual fact.
  const { data: effective, isLoading: effectiveLoading } = useEffectiveAssetTags(detailAsset?.id);
  const { tagBusy, handleTagAction } = useScopedTagMutation({
    assetId: detailAsset?.id,
    styleGroupId: group.id,
    onSuccess: (assetId) => {
      queryClient.invalidateQueries({ queryKey: ["effective-asset-tags", assetId] });
      queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
      queryClient.invalidateQueries({ queryKey: ["assets"] });
    },
  });

  // Refreshes the group's own shared facts and its search entry. It deliberately
  // does NOT copy tags between files any more — that is what made a technical
  // drawing inherit a photograph's view and colours.
  const handleRefreshGroupMetadata = async () => {
    setSyncingTags(true);
    try {
      await adminApi("refresh-group-metadata", { group_id: group.id });
      queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
      queryClient.invalidateQueries({ queryKey: ["style-groups"] });
      toast("Group metadata refreshed", {
        description: "Shared product facts and search were updated. Individual file tags were not changed.",
      });
    } catch (e: any) {
      toast.error("Refresh failed", { description: e.message });
    } finally {
      setSyncingTags(false);
    }
  };

  async function handleAssetCheckout(assetId: string) {
    try {
      const { data, error } = await supabase.functions.invoke("helper-api/tokens", {
        body: { action: "checkout", asset_id: assetId },
      });
      if (error || !data?.ok) {
        toast.error("Could not create checkout link", { description: error?.message ?? data?.error });
        return;
      }
      window.location.href = data.url;
    } catch (e: unknown) {
      toast.error("Checkout failed", { description: e instanceof Error ? e.message : String(e) });
    }
  }

  function handleOpenAssetFolder(a: Asset) {
    if (!nasConfig) return;
    const assetPaths = getPathDisplayModes(a.relative_path, nasConfig, null);
    const mode = getPreferredPathMode();
    const fullPath = mode === "unc_ip" ? assetPaths.uncIp : mode === "synology_drive" ? assetPaths.remote : assetPaths.uncHost;
    if (!fullPath) { toast.error("No path available for current path mode"); return; }
    const lastSep = Math.max(fullPath.lastIndexOf("\\"), fullPath.lastIndexOf("/"));
    const folder = fullPath.substring(0, lastSep);
    const el = document.createElement("a");
    el.href = buildOpenFolderUri(folder); el.rel = "noopener"; el.style.display = "none";
    document.body.appendChild(el); el.click(); setTimeout(() => el.remove(), 0);
  }

  async function handleCopyPath(text: string, label: string) {
    await navigator.clipboard.writeText(text);
    toast.success(`Copied ${label}`);
  }

  async function handleDownloadAll() {
    if (!groupAssets || groupAssets.length === 0) return;
    if (groupAssets.length > 50) {
      toast.error("This group has more than 50 files", { description: "Check out files individually for this large group." });
      return;
    }
    const tokens: string[] = [];
    const failures: string[] = [];
    for (const asset of groupAssets) {
      try {
        const { data, error } = await supabase.functions.invoke("helper-api/tokens", {
          body: { action: "checkout", asset_id: asset.id },
        });
        const response = error?.context;
        const details = response instanceof Response ? await response.json().catch(() => null) : null;
        if (error || !data?.ok || !/^[a-f0-9]{32}$/.test(data.token ?? "")) {
          throw new Error(details?.error ?? data?.error ?? error?.message ?? "Could not create checkout link");
        }
        tokens.push(data.token);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        failures.push(`${asset.filename}: ${reason}`);
      }
    }
    if (tokens.length > 0) {
      window.location.href = `popdam://checkout-batch?tokens=${tokens.join(",")}`;
      toast(`Opening ${tokens.length} file(s) in PopDAM Helper…`);
      if (failures.length > 0) {
        toast.warning(`Skipped ${failures.length} file(s)`, { description: failures[0] });
      }
    } else {
      toast.error("Could not download any files", { description: failures[0] });
    }
  }

  // Hero placeholder gradient hue
  const hue = skuToHue(group.sku);
  const heroInitials = group.sku.slice(0, 2).toUpperCase();

  // Category + stage label for hero
  const heroCategoryLabel = [group.product_category, group.stage].filter(Boolean).join(" · ");

  // WfTag label from detailAsset
  const wfStatus = detailAsset?.workflow_status;

  // Build "Category · Stage" for title block
  const titleSubline = [group.product_category, group.stage].filter(Boolean).join(" · ");

  const heroEl = (
    <>
          {/* ── Hero (16:10) ──────────────────────────────────── */}
          <div
            className="relative flex-shrink-0 overflow-hidden cursor-pointer"
            style={{
              // Split layout: a near-square preview fills the left column with
              // little dead space. Stacked: a short banner so the tabs get room.
              aspectRatio: split ? "1/1" : "16/10",
              maxHeight: split ? "52vh" : compact ? "26vh" : "34vh",
            }}
            onClick={() => { if (displayThumbnail) setLightboxUrl(displayThumbnail); }}
          >
            {displayThumbnail ? (
              <img src={displayThumbnail} alt={group.sku} className="h-full w-full object-contain bg-[var(--pd-surface-2,hsl(var(--muted)/0.5))]" />
            ) : (
              <div
                className="h-full w-full flex items-center justify-center text-white/60 text-3xl font-black select-none"
                style={{
                  background: `linear-gradient(135deg, hsl(${hue},55%,38%) 0%, hsl(${(hue + 40) % 360},45%,26%) 100%)`,
                }}
              >
                {heroInitials}
              </div>
            )}

            {/* Licensed / Generic badge — top-left */}
            <div className="absolute top-2 left-2">
              {group.is_licensed ? (
                <span className="rounded-md px-2 py-0.5 text-[10px] font-semibold bg-black/50 backdrop-blur-sm text-yellow-300 border border-yellow-400/30">
                  Licensed
                </span>
              ) : (
                <span className="rounded-md px-2 py-0.5 text-[10px] font-semibold bg-black/40 backdrop-blur-sm text-white/75 border border-white/15">
                  Generic
                </span>
              )}
            </div>

            {/* Product mockup — top-right, beside Close; uses the thumbnail currently in the hero */}
            {displayThumbnail && (
              <button
                className={cn("absolute top-2 h-7 w-7 rounded-full bg-black/45 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white hover:bg-black/65 transition-colors", split ? "right-2" : "right-11")}
                onClick={(e) => {
                  e.stopPropagation();
                  openMockupTool();
                }}
                aria-label="Create product mockup"
                title="Create product mockup"
              >
                <Box className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Close button — top-right (in the split layout it sits on the tab bar) */}
            {!split && <button
              className="absolute top-2 right-2 h-7 w-7 rounded-full bg-black/45 backdrop-blur-sm border border-white/15 flex items-center justify-center text-white hover:bg-black/65 transition-colors"
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              aria-label="Close"
            >
              <X className="h-3.5 w-3.5" />
            </button>}

            {/* Category label — bottom-left */}
            {heroCategoryLabel && (
              <div className="absolute bottom-2 left-2">
                <span className="rounded-md px-2 py-0.5 text-[10px] font-medium bg-black/45 backdrop-blur-sm text-white/90 border border-white/10">
                  {heroCategoryLabel}
                </span>
              </div>
            )}

            {/* Carousel arrows — only if multiple thumbnails */}
            {thumbStrip.length > 1 && (
              <>
                <button
                  className="absolute left-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/70 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedAssetId(null);
                    setCarouselIndex((i) => (i === 0 ? thumbStrip.length - 1 : i - 1));
                  }}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center text-white hover:bg-black/70 transition-colors"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedAssetId(null);
                    setCarouselIndex((i) => (i === thumbStrip.length - 1 ? 0 : i + 1));
                  }}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <div className="absolute bottom-2 right-2 rounded-full bg-black/50 backdrop-blur-sm px-2 py-0.5 text-[10px] text-white">
                  {carouselIndex + 1}/{thumbStrip.length}
                </div>
              </>
            )}
          </div>
    </>
  );
  const thumbsEl = (
    <>
          {/* Thumbnail strip */}
          {thumbStrip.length > 1 && (
            <div className={cn(
              "flex flex-wrap gap-1 px-3 max-h-24 overflow-y-auto bg-[var(--pd-surface-2,hsl(var(--muted)/0.3))] border-b border-[var(--pd-border,hsl(var(--border)))]",
              compact ? "py-1" : "py-1.5",
            )}>
              {thumbStrip.map((a, idx) => (
                <button
                  key={a.id}
                  className={cn(
                    "relative shrink-0 rounded overflow-hidden border-2 transition-colors",
                    split ? "h-11 w-11" : compact ? "h-7 w-7" : "h-9 w-9",
                    detailAsset?.id === a.id ? "border-primary" : "border-transparent hover:border-muted-foreground/30"
                  )}
                  onClick={() => { setSelectedAssetId(null); setCarouselIndex(idx); }}
                >
                  <img src={a.thumbnail_url!} alt={getAssetDisplayName(a)} className="h-full w-full object-cover" />
                  {a.id === localPrimaryId && (
                    <Star
                      aria-label="Cover image"
                      className="absolute top-0.5 left-0.5 h-2.5 w-2.5 fill-amber-400 text-amber-500 drop-shadow"
                    />
                  )}
                </button>
              ))}
            </div>
          )}
    </>
  );
  const titleEl = (
    <>
          {/* ── Title block ───────────────────────────────────── */}
          <div className={cn(
            "flex-shrink-0 px-4 border-b border-[var(--pd-border,hsl(var(--border)))]",
            compact ? "pt-1.5 pb-1.5" : "pt-3 pb-2",
          )}>
            <div className="flex items-start justify-between gap-2">
              <div className={cn("min-w-0 flex-1", compact ? "space-y-0" : "space-y-0.5")}>
                {/* Mono SKU */}
                <p className={cn(
                  "font-mono font-[600] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))] tracking-tight",
                  compact ? "text-[11px]" : "text-[13px]",
                )}>
                  {group.sku}
                </p>
                {/* Property name / ERP description */}
                <p className={cn(
                  "font-[800] text-[var(--pd-fg,hsl(var(--foreground)))] leading-tight",
                  !split && "truncate",
                  compact ? "text-[15px]" : "text-[19px]",
                )}>
                  {itemDescription ?? group.sku}
                </p>
                {/* WfTag + Category · Stage */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {wfStatus && wfStatus !== "other" && (
                    <span className="rounded bg-[hsl(var(--muted))] px-1.5 py-0.5 text-[11px] font-medium capitalize text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
                      {wfStatus.replace(/_/g, " ")}
                    </span>
                  )}
                  {titleSubline && (
                    <span className="text-[12.5px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]">
                      {titleSubline}
                    </span>
                  )}
                </div>
              </div>
              {/* AI tag + checkout bar */}
              <div className="flex items-center gap-1 shrink-0 mt-0.5">
                <CheckoutBar assetId={detailAsset?.id} />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={handleAiTag}
                      disabled={aiTagging || !detailAsset?.thumbnail_url}
                    >
                      {aiTagging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {aiTagging ? "Re-tagging…" : !detailAsset?.thumbnail_url ? "No thumbnail — cannot re-tag" : "Re-tag with AI"}
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>
    </>
  );
  const tabsEl = (
    <>
          {/* ── Sticky tabs ───────────────────────────────────── */}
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
    </>
  );
  const contentEl = (
    <>
          {/* ── Scrollable tab content ───────────────────────── */}
          <div className="flex-1 overflow-y-auto">

            {/* ===== OVERVIEW TAB ===== */}
            {activeTab === "overview" && (
              <div
                className={cn(
                  "p-4",
                  contentCols > 1
                    ? "[column-gap:1.5rem] [&>*]:mb-5 [&>*]:break-inside-avoid"
                    : "space-y-5",
                )}
                style={contentCols > 1 ? { columnCount: contentCols } : undefined}
              >

                {/* DETAILS */}
                <div>
                  <SectionLabel>Details</SectionLabel>
                  <dl className="space-y-0.5">
                    <DlRow label="SKU">{group.sku}</DlRow>
                    <DlRow label="Licensor">{detailAsset?.licensor_name ?? (group.is_licensed ? "—" : null)}</DlRow>
                    <DlRow label="Property">{detailAsset?.property_name ?? null}</DlRow>
                    <DlRow label="Customer">{group.customer}</DlRow>
                    <DlRow label="Program">{group.program}</DlRow>
                    <DlRow label="Division">{group.division_name}</DlRow>
                    <DlRow label="Category">{group.product_category}</DlRow>
                    <DlRow label="Stage">{group.stage}</DlRow>
                    {!isLegacyGroup && (
                      <>
                        <DlRow label="MG01">{group.mg01_name ? `${group.mg01_code} — ${group.mg01_name}` : group.mg01_code}</DlRow>
                        <DlRow label="MG02">{group.mg02_name ? `${group.mg02_code} — ${group.mg02_name}` : group.mg02_code}</DlRow>
                        <DlRow label="MG03">{group.mg03_name ? `${group.mg03_code} — ${group.mg03_name}` : group.mg03_code}</DlRow>
                      </>
                    )}
                    <DlRow label="Size">{group.size_name ? `${group.size_code} — ${group.size_name}` : group.size_code}</DlRow>
                    {(group as any).designer_name && <DlRow label="Designer">{(group as any).designer_name}</DlRow>}
                    {(group as any).technical_designer_name && <DlRow label="Tech Designer">{(group as any).technical_designer_name}</DlRow>}
                    {(group as any).freelancer_name && <DlRow label="Freelancer">{(group as any).freelancer_name}</DlRow>}
                  </dl>
                </div>

                {/* Designer conflict warning */}
                {(group as any).designer_conflict && (
                  <div className="rounded-md border border-[hsl(var(--warning)/0.5)] bg-[hsl(var(--warning)/0.08)] px-3 py-2">
                    <p className="text-[11px] text-[hsl(var(--warning))] font-semibold">Designer Conflict</p>
                    <p className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">
                      Files in this group have different designer names. Review individual files to resolve.
                    </p>
                  </div>
                )}

                {/* Workflow status editable */}
                {detailAsset && (
                  <div>
                    <SectionLabel>Workflow</SectionLabel>
                    <Select
                      value={detailAsset.workflow_status ?? "other"}
                      onValueChange={(v) => updateAsset.mutate({ workflow_status: v })}
                    >
                      <SelectTrigger className="h-8 text-[13px] w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Constants.public.Enums.workflow_status.map((ws) => (
                          <SelectItem key={ws} value={ws} className="capitalize text-xs">
                            {ws.replace(/_/g, " ")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* LOCATION */}
                {detailAsset && (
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
                )}

                {/* TAGS — Style Group facts and this file's own facts, kept apart */}
                {detailAsset && (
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
                )}

                {/* GROUP ARTWORK SUMMARY — a product-level fact, distinct from
                    the per-file AI analysis directly below it. */}
                {(group as { group_ai_description?: string | null }).group_ai_description && (
                  <div>
                    <SectionLabel>
                      <span
                        className="flex items-center gap-1.5"
                        title={`Source: ${(group as { group_ai_description_source?: string | null }).group_ai_description_source ?? "unknown"}${
                          (group as { group_ai_description_model?: string | null }).group_ai_description_model
                            ? ` · Model: ${(group as { group_ai_description_model?: string | null }).group_ai_description_model}`
                            : ""
                        }`}
                      >
                        <Layers className="h-3 w-3" /> Group Artwork Summary
                      </span>
                    </SectionLabel>
                    <p className="text-[12px] text-foreground/80 leading-relaxed">
                      {(group as { group_ai_description?: string | null }).group_ai_description}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      Describes the whole product, built from several representative files. It is not a
                      description of the file selected above.
                    </p>
                  </div>
                )}

                {/* AI ANALYSIS — this file only */}
                {detailAsset && (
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
                )}

                {/* FILE DATES */}
                {detailAsset && (
                  <div>
                    <SectionLabel><span className="flex items-center gap-1.5"><Clock className="h-3 w-3" /> File Dates</span></SectionLabel>
                    <dl className="space-y-0.5">
                      <DlRow label="Modified">{format(new Date(detailAsset.modified_at), "MMM d, yyyy HH:mm")}</DlRow>
                      <DlRow label="Created">{detailAsset.file_created_at ? format(new Date(detailAsset.file_created_at), "MMM d, yyyy HH:mm") : null}</DlRow>
                    </dl>
                    <div className="mt-2 pt-2 border-t border-[var(--pd-border,hsl(var(--border)/0.5))]">
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground/60 mb-1">DAM Internal</p>
                      <dl className="space-y-0.5">
                        <DlRow label="Ingested">{detailAsset.ingested_at ? format(new Date(detailAsset.ingested_at), "MMM d, yyyy HH:mm") : null}</DlRow>
                        <DlRow label="Last Scanned">{detailAsset.last_seen_at ? format(new Date(detailAsset.last_seen_at), "MMM d, yyyy HH:mm") : null}</DlRow>
                        <DlRow label="AI Tagged">{(detailAsset as any).ai_tagged_at ? format(new Date((detailAsset as any).ai_tagged_at), "MMM d, yyyy HH:mm") : "Not tagged"}</DlRow>
                      </dl>
                    </div>
                  </div>
                )}

                {/* PRODUCTION POs */}
                <div>
                  <SectionLabel>
                    <span className="flex items-center gap-1.5"><ClipboardList className="h-3 w-3" /> Production POs</span>
                  </SectionLabel>
                  {group.sku && productionOrdersPending ? (
                    <p className="text-[12px] text-muted-foreground/50">Loading production POs…</p>
                  ) : productionOrdersFailed && !productionOrders ? (
                    <div role="alert" className="flex items-center gap-2 text-[12px] text-destructive">
                      <span>Could not load production POs. Try again later.</span>
                      <button
                        type="button"
                        onClick={() => void refetchProductionOrders()}
                        className="font-medium underline hover:no-underline cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : !productionOrders || productionOrders.length === 0 ? (
                    <p className="text-[12px] text-muted-foreground/50">No production POs recorded for this SKU</p>
                  ) : (
                    <div className="space-y-2">
                      {productionOrders.map((order) => (
                        <div
                          key={order.id}
                          className="rounded-lg border border-[var(--pd-border,hsl(var(--border)))] px-3 py-2 text-[13px]"
                        >
                          <div className="group flex items-center gap-2">
                            <span className="font-mono font-semibold text-foreground">{order.prod_order_number}</span>
                            <CopyInlineButton value={order.prod_order_number} label="production PO" />
                            {order.order_status && (
                              <Badge variant="outline" className="ml-auto h-4 text-[10px]">
                                {order.order_status}
                              </Badge>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground/75">
                            {order.customer_name && <span>{order.customer_name}</span>}
                            {order.quantity !== null && <span>Qty {Number(order.quantity).toLocaleString()}</span>}
                            {formatDateValue(order.due_date) && <span>Due {formatDateValue(order.due_date)}</span>}
                            {formatDateValue(order.order_date) && <span>Ordered {formatDateValue(order.order_date)}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* STYLE GUIDE SOURCES */}
                {group.is_licensed && (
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
                )}

                {/* PRODUCT DETAILS (rich-PDF extraction) */}
                <RichProductDetails rich={group.rich_metadata} />

                {/* FOLDER PATH */}
                <div>
                  <SectionLabel><span className="flex items-center gap-1.5"><HardDrive className="h-3 w-3" /> Folder</span></SectionLabel>
                  <div className="rounded-lg border border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface-2,hsl(var(--muted)/0.3))] p-2.5">
                    <p
                      className="font-mono text-[11.5px] text-[var(--pd-fg-muted,hsl(var(--muted-foreground)))]"
                      style={{ wordBreak: "break-all" }}
                    >
                      {group.folder_path}
                    </p>
                  </div>
                </div>

                {/* ALTERNATIVE IMAGES */}
                <FindAlternativeImages
                  group={group}
                  onIngested={() => {
                    queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
                    queryClient.invalidateQueries({ queryKey: ["style-groups"], refetchType: "none" });
                  }}
                />
              </div>
            )}

            {/* ===== FILES TAB ===== */}
            {activeTab === "files" && (
              <div className={cn("p-3", filesGrid ? "grid content-start gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]" : "space-y-1")}>
                {assetsLoading ? (
                  <div className="flex items-center gap-2 text-[12px] text-muted-foreground py-6 justify-center">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading files…
                  </div>
                ) : (
                  orderedAssets.map((asset) => {
                    const isCover = asset.id === localPrimaryId;
                    const hasThumb = !!asset.thumbnail_url;
                    const thumbIdx = thumbStrip.findIndex((a) => a.id === asset.id);
                    const isViewing = asset.id === detailAsset?.id;
                    const displayName = getAssetDisplayName(asset);
                    const uncPath = nasConfig ? getPathDisplayModes(asset.relative_path, nasConfig, null).uncHost : null;
                    const isSuperseded = (asset as any).is_superseded ?? false;

                    return (
                      <ContextMenu key={asset.id}>
                        <ContextMenuTrigger asChild>
                          <div
                            className={cn(
                              "group flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer transition-colors border",
                              isViewing
                                ? "bg-[var(--pd-accent,hsl(var(--primary)/0.08))] border-[var(--pd-accent,hsl(var(--primary)/0.3))]"
                                : "border-transparent hover:bg-[hsl(var(--muted)/0.5)] hover:border-[var(--pd-border,hsl(var(--border)))]"
                            )}
                            aria-current={isViewing || undefined}
                            onClick={() => {
                              setSelectedAssetId(asset.id);
                              if (thumbIdx >= 0) setCarouselIndex(thumbIdx);
                            }}
                          >
                            {/* Thumbnail, falling back to a file type tile */}
                            {hasThumb ? (
                              <div className="h-9 w-9 shrink-0 rounded-md overflow-hidden border border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface-2,hsl(var(--muted)/0.5))]">
                                <img
                                  src={asset.thumbnail_url!}
                                  alt={displayName}
                                  className="h-full w-full object-cover"
                                  loading="lazy"
                                />
                              </div>
                            ) : (
                              <div
                                className={cn(
                                  "h-9 w-9 shrink-0 rounded-md flex items-center justify-center text-[10px] font-bold uppercase",
                                  fileTypeTileClass(asset.file_type)
                                )}
                              >
                                {asset.file_type}
                              </div>
                            )}

                            {/* Info */}
                            <div className="flex-1 min-w-0 space-y-0.5">
                              <p className="font-mono text-[13px] font-[600] truncate" title={displayName}>
                                {formatFilename(displayName, filesGrid ? 34 : 26)}
                              </p>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] text-muted-foreground">{formatSize(asset.file_size)}</span>
                                {hasThumb ? (
                                  <span className="text-[10px] text-green-600 dark:text-green-400">preview ready</span>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground/50">no preview</span>
                                )}
                                {isSuperseded && (
                                  <Badge variant="outline" className="text-[9px] h-4 px-1 text-muted-foreground/60">superseded</Badge>
                                )}
                                {isCover && (
                                  <Badge variant="default" className="text-[9px] h-4 px-1 gap-0.5">
                                    <Star className="h-2.5 w-2.5 fill-current" /> Cover
                                  </Badge>
                                )}
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                              {!isCover && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                                      onClick={() => setCover.mutate(asset.id)}
                                      disabled={!hasThumb || setCover.isPending}
                                    >
                                      <Star className="h-3 w-3" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent side="left" className="text-xs">
                                    {hasThumb ? "Set as cover" : "No thumbnail available"}
                                  </TooltipContent>
                                </Tooltip>
                              )}
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
                                    onClick={() => handleAssetCheckout(asset.id)}
                                  >
                                    <Download className="h-3 w-3" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent side="left" className="text-xs">Download</TooltipContent>
                              </Tooltip>
                            </div>
                          </div>
                        </ContextMenuTrigger>

                        <ContextMenuContent className="w-52">
                          <ContextMenuItem onClick={() => handleAssetCheckout(asset.id)}>
                            <Download className="h-3.5 w-3.5 mr-2" />
                            Check Out &amp; Open
                          </ContextMenuItem>
                          {nasConfig && (
                            <ContextMenuItem onClick={() => handleOpenAssetFolder(asset)}>
                              <FolderOpen className="h-3.5 w-3.5 mr-2" />
                              Open Containing Folder
                            </ContextMenuItem>
                          )}
                          <ContextMenuSeparator />
                          <ContextMenuItem onClick={() => handleCopyPath(asset.relative_path, "relative path")}>
                            <Copy className="h-3.5 w-3.5 mr-2" />
                            Copy Relative Path
                          </ContextMenuItem>
                          {uncPath && (
                            <ContextMenuItem onClick={() => handleCopyPath(uncPath, "UNC path")}>
                              <Copy className="h-3.5 w-3.5 mr-2" />
                              Copy UNC Path
                            </ContextMenuItem>
                          )}
                        </ContextMenuContent>
                      </ContextMenu>
                    );
                  })
                )}
              </div>
            )}

            {/* Keep searches and restores mounted when the admin views another file. */}
            {isAdmin && orderedAssets.map(asset => {
              const visible = activeTab === "files" && asset.id === detailAsset?.id;
              if (!visible && !searchedFiles.has(asset.id)) return null;
              return (
                <div key={asset.id} hidden={!visible} className="px-3 pb-3">
                  <OlderCopiesSection
                    assetId={asset.id}
                    relativePath={asset.relative_path}
                    fileSize={asset.file_size}
                    modifiedAt={asset.modified_at}
                    onSearchStart={() => setSearchedFiles(previous => new Set(previous).add(asset.id))}
                  />
                </div>
              );
            })}

            {/* ===== ACTIVITY TAB ===== */}
            {activeTab === "activity" && (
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
            )}
          </div>
    </>
  );
  const footerEl = (
    <>
          {/* ── Sticky footer ─────────────────────────────────── */}
          <div className="mt-auto flex-shrink-0 flex items-center gap-2 px-3 py-2.5 border-t border-[var(--pd-border,hsl(var(--border)))] bg-[var(--pd-surface,hsl(var(--background)))]">
            <Button
              className="flex-1 gap-1.5 text-[13px] h-8 bg-[var(--pd-accent,hsl(var(--primary)))] text-[var(--pd-accent-fg,hsl(var(--primary-foreground)))] hover:opacity-90"
              onClick={handleDownloadAll}
              disabled={!groupAssets || groupAssets.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              Download all
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={async () => {
                    await navigator.clipboard.writeText(window.location.href);
                    toast("Link copied");
                  }}
                >
                  <Share2 className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Share</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  disabled={!detailAsset || !nasConfig}
                  onClick={() => { if (detailAsset) handleOpenAssetFolder(detailAsset); }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Open folder</TooltipContent>
            </Tooltip>
          </div>
    </>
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
