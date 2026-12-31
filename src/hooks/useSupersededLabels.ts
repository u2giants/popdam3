import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Asset } from "@/types/assets";

/** What the database says about one file (#2748). `superseded` alone decides the label. */
export interface SupersededLabel {
  superseded: boolean;
  /** Why the daily check marked it; null when only a person did. */
  reason: "name" | "folder" | null;
  newerAssetId: string | null;
  /** A person set or removed the label; their answer wins. */
  corrected: boolean;
}
export type SupersededLabels = ReadonlyMap<string, SupersededLabel>;

const QUERY_KEY = "superseded-labels";
const IDS_PER_CALL = 200;
const NO_LABELS: SupersededLabels = new Map();

async function fetchLabels(ids: string[]): Promise<SupersededLabels> {
  const groups: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_CALL) groups.push(ids.slice(i, i + IDS_PER_CALL));
  const answers = await Promise.all(groups.map(async (group) => {
    const { data, error } = await supabase.rpc("get_superseded_labels", { p_asset_ids: group });
    if (error) throw new Error(error.message);
    return data ?? [];
  }));
  return new Map(answers.flat().map((row) => [row.asset_id, {
    superseded: row.superseded,
    reason: row.reason as SupersededLabel["reason"],
    newerAssetId: row.newer_asset_id,
    corrected: row.corrected,
  }]));
}

/**
 * Superseded labels for the files on screen. Empty while the label is switched off, and after a
 * failed call: a file list never breaks because of a label. `ready` tells an empty answer from none.
 */
export function useSupersededLabels(assetIds: readonly string[]): { labels: SupersededLabels; ready: boolean } {
  // Sorted, so a new sort order or cover does not ask again.
  const ids = useMemo(() => [...new Set(assetIds)].sort(), [assetIds]);
  const { data, isSuccess } = useQuery({
    // A missing label is not worth the "could not be loaded" message; the warning below is enough.
    meta: { showsOwnError: true },
    queryKey: [QUERY_KEY, ids],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      try {
        return await fetchLabels(ids);
      } catch (error) {
        console.warn("Superseded labels could not be loaded", error);
        throw error;
      }
    },
  });
  return { labels: isSuccess ? data : NO_LABELS, ready: isSuccess };
}

/**
 * Whether the label is switched on. The label call answers "off" and "no label" alike, and a
 * correction made while it is off would show nothing, so the correction button asks this first.
 */
export function useSupersededLabelOn(enabled: boolean): boolean {
  const { data = false } = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["superseded-label-on"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: row, error } = await supabase
        .from("admin_config")
        .select("value")
        .eq("key", "SUPERSEDED_LABEL_ENABLED")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return row?.value === true;
    },
  });
  return data;
}

/** One file by id, for a file that may not be on the current page. Null when it is gone. */
export function useLinkedAsset(assetId: string | null) {
  return useQuery({
    meta: { showsOwnError: true },
    // Under "assets", so an edit in the file panel refreshes it like any other file.
    queryKey: ["assets", "linked", assetId],
    enabled: !!assetId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("assets")
        .select("*")
        .eq("id", assetId!)
        .eq("is_deleted", false)
        .is("file_missing_at", null)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data as Asset | null;
    },
  });
}

/** Saves an administrator's correction: true, false, or null to undo it. */
export function useSupersededCorrection(assetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (superseded: boolean | null) => {
      const { error } = await supabase.rpc("set_superseded_correction", {
        p_asset_id: assetId,
        // Null is allowed and means "undo"; the generated types cannot say so.
        p_superseded: superseded as boolean,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }),
    onError: (error) => {
      toast.error("The correction was not saved", { description: error.message });
    },
  });
}
