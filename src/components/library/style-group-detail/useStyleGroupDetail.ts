import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import type { Asset } from "@/types/assets";
import { useAdminApi } from "@/hooks/useAdminApi";
import { useEffectiveAssetTags } from "@/hooks/useEffectiveAssetTags";
import { useNasConfig } from "@/hooks/useNasConfig";
import { useScopedTagMutation } from "@/hooks/useScopedTagMutation";
import { useSingleAssetTagging } from "@/hooks/useSingleAssetTagging";
import { isLegacyErpItem } from "@/lib/canonical-erp-items";
import { buildMockupUrl, pickMockupRoute, type MockupUrlOptions } from "@/lib/mockup-tool";
import { buildOpenFolderUri, getPreferredPathMode } from "@/lib/open-folder";
import { getAssetDisplayName, getPathDisplayModes, getUserSyncRoot } from "@/lib/path-utils";
import { fetchStyleProductionOrders } from "@/lib/productionOrders";

/** Everything the style-group panel loads and saves, and which file it is showing. */
export function useStyleGroupDetail(group: StyleGroup) {
  const queryClient = useQueryClient();
  const { call: adminApi } = useAdminApi();
  const [localPrimaryId, setLocalPrimaryId] = useState<string | null>(group.primary_asset_id);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [carouselIndex, setCarouselIndex] = useState(0);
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

  const handleImagesIngested = () => {
    queryClient.invalidateQueries({ queryKey: ["style-group-assets", group.id] });
    queryClient.invalidateQueries({ queryKey: ["style-groups"], refetchType: "none" });
  };

  return {
    // which file is showing
    localPrimaryId, carouselIndex, setCarouselIndex, setSelectedAssetId,
    orderedAssets, thumbStrip, detailAsset, displayThumbnail,
    // loaded data
    itemDescription, isLegacyGroup, groupAssets, assetsLoading, nasConfig, paths,
    sourceFiles, sourceFilesFailed, sourceFilesPending,
    styleGuideLinks, styleGuideLinksFailed, styleGuideLinksPending,
    productionOrders, productionOrdersFailed, productionOrdersPending, refetchProductionOrders,
    effective, effectiveLoading,
    // saves
    setCover, updateAsset, aiTagging, handleAiTag, tagBusy, handleTagAction,
    syncingTags, handleRefreshGroupMetadata, handleImagesIngested,
    // actions
    openMockupTool, handleAssetCheckout, handleOpenAssetFolder, handleCopyPath, handleDownloadAll,
  };
}

/** Each part of the panel picks only the pieces it needs from this. */
export type StyleGroupDetail = ReturnType<typeof useStyleGroupDetail>;
