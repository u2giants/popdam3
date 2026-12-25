import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminApi } from "@/hooks/useAdminApi";
import { supabase } from "@/integrations/supabase/client";
import { applyStyleTrackerJevRanking } from "@/lib/style-tracker-candidates";
import { searchCandidates, searchManualCandidates } from "./api";
import { JEV_MATCH_FIELDS } from "./columns";
import { fieldLabel, fieldValue, fuzzyCandidate, hasFieldMatch, hasManualResolution, normalized } from "./helpers";
import type { FieldKey, JevRankingResponse, LinkCandidate, ReviewItem, StyleRow } from "./types";

export type ReviewQueue = ReturnType<typeof useReviewQueue>;

/** Values typed in Master Data that still need an administrator to match or keep as they are. */
export function useReviewQueue({ rows, designerKeys, isAdmin }: { rows: StyleRow[]; designerKeys: Set<string>; isAdmin: boolean }) {
  const queryClient = useQueryClient();
  const { call: callAdminApi } = useAdminApi();
  const [selectedReviewKey, setSelectedReviewKey] = useState<string | null>(null);
  const [resolvedReviewKeys, setResolvedReviewKeys] = useState<Set<string>>(() => new Set());
  const [manualCandidateSearch, setManualCandidateSearch] = useState("");
  const [showAllManualCandidates, setShowAllManualCandidates] = useState(false);

  const reviewItems = useMemo(() => {
    const items = new Map<string, ReviewItem>();
    for (const row of rows) {
      for (const field of ["sku", "customer", "licensor", "designer", "factory"] as FieldKey[]) {
        if (hasManualResolution(row, field)) continue;
        const rawValue = fieldValue(row, field);
        if (!rawValue) continue;
        if (field === "designer" && designerKeys.has(normalized(String(rawValue)))) continue;
        if (hasFieldMatch(row, field) && !fuzzyCandidate(row, field)) continue;
        const key = `${field}:${normalized(rawValue)}`;
        if (resolvedReviewKeys.has(key)) continue;
        const existing = items.get(key);
        if (existing) existing.count += 1;
        else items.set(key, { key, fieldKey: field, label: fieldLabel(field), rawValue, count: 1 });
      }
    }
    return [...items.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [designerKeys, rows, resolvedReviewKeys]);

  const selectedReviewItem = reviewItems.find((item) => item.key === selectedReviewKey) ?? reviewItems[0] ?? null;
  const candidateQuery = useQuery({
    queryKey: ["style-candidates", selectedReviewItem?.key],
    queryFn: () => searchCandidates(selectedReviewItem),
    enabled: isAdmin && Boolean(selectedReviewItem),
  });
  const jevCandidateKey = (candidateQuery.data ?? [])
    .map((candidate) => `${candidate.target_id}:${candidate.target_label}`)
    .join("|");
  const jevRankingQuery = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["style-candidates-jev", selectedReviewItem?.key, jevCandidateKey],
    queryFn: async () => await callAdminApi("rank-master-data-match-candidates", {
      field_key: selectedReviewItem!.fieldKey,
      raw_value: selectedReviewItem!.rawValue,
      candidates: (candidateQuery.data ?? []).map((candidate) => ({
        target_id: candidate.target_id,
        target_label: candidate.target_label,
      })),
    }, { maxRetries: 0 }) as JevRankingResponse,
    enabled: isAdmin && Boolean(selectedReviewItem) &&
      JEV_MATCH_FIELDS.has(selectedReviewItem?.fieldKey ?? "sku") &&
      (candidateQuery.data?.length ?? 0) >= 1,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const displayedCandidates = useMemo(
    () => applyStyleTrackerJevRanking(candidateQuery.data ?? [], jevRankingQuery.data?.ranking),
    [candidateQuery.data, jevRankingQuery.data?.ranking],
  );
  const manualCandidateQuery = useQuery({
    queryKey: ["style-manual-candidates", selectedReviewItem?.key, manualCandidateSearch, showAllManualCandidates],
    queryFn: () => searchManualCandidates(selectedReviewItem, manualCandidateSearch, showAllManualCandidates),
    enabled: isAdmin && Boolean(selectedReviewItem) && (showAllManualCandidates || manualCandidateSearch.trim().length >= 2) && !candidateQuery.isFetching && (candidateQuery.data ?? []).length === 0,
  });

  useEffect(() => {
    setManualCandidateSearch("");
    setShowAllManualCandidates(false);
  }, [selectedReviewItem?.key]);

  const removeResolvedReviewItem = (item: ReviewItem) => {
    setResolvedReviewKeys((current) => new Set(current).add(item.key));
    setSelectedReviewKey(null);
  };

  const resolveCanonical = useMutation({
    mutationFn: async ({ item, candidate }: { item: ReviewItem; candidate: LinkCandidate }) => {
      const { error } = await supabase.rpc("upsert_style_tracker_value_resolution", {
        p_field_key: item.fieldKey,
        p_raw_value: item.rawValue,
        p_resolution_type: "canonical",
        p_target_schema: candidate.target_schema,
        p_target_table: candidate.target_table,
        p_target_id: candidate.target_id,
        p_target_label: candidate.target_label,
      });
      if (error) throw error;
      return item;
    },
    onSuccess: (item) => {
      removeResolvedReviewItem(item);
      toast.success("Master Data link saved");
      queryClient.invalidateQueries({ queryKey: ["style-rows"] });
      queryClient.invalidateQueries({ queryKey: ["style-candidates"] });
      queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
    },
    onError: (error) => toast.error("Could not save link", { description: error.message }),
  });

  const resolveLocal = useMutation({
    mutationFn: async (item: ReviewItem) => {
      const { error } = await supabase.rpc("upsert_style_tracker_value_resolution", {
        p_field_key: item.fieldKey,
        p_raw_value: item.rawValue,
        p_resolution_type: "master_data",
        p_local_value: item.rawValue,
      });
      if (error) throw error;
      return item;
    },
    onSuccess: (item) => {
      removeResolvedReviewItem(item);
      toast.success("Master Data-only value saved");
      queryClient.invalidateQueries({ queryKey: ["style-rows"] });
      queryClient.invalidateQueries({ queryKey: ["style-candidates"] });
      queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
    },
    onError: (error) => toast.error("Could not save Master Data value", { description: error.message }),
  });

  return {
    reviewItems, selectedReviewItem, setSelectedReviewKey, displayedCandidates, candidateQuery, jevRankingQuery,
    manualCandidateQuery, manualCandidateSearch, setManualCandidateSearch, showAllManualCandidates, setShowAllManualCandidates,
    resolveCanonical, resolveLocal,
  };
}
