import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { nullableArg } from "@/lib/database-types";
import { ORDER_LIST_SELECT, ORDER_LIST_SUMMARY_QUERY_KEY } from "@/hooks/useOrderList";
import type { OrderListRow } from "@/types/order-list";
import { TRIAGE_SELECT, buildTriageItems, type TriageAction, type TriageRow } from "@/lib/coldlion-triage";

export const COLDLION_TRIAGE_QUERY_KEY = ["coldlion-triage"] as const;

function orderListTable() {
  return supabase.schema("api").from("dam_order_list");
}

export function useColdLionTriage() {
  return useQuery({
    meta: { showsOwnError: true },
    queryKey: COLDLION_TRIAGE_QUERY_KEY,
    queryFn: async () => {
      const { data, error } = await orderListTable()
        .select<string, TriageRow>(TRIAGE_SELECT)
        .or("coldlion_quantity_ordered.not.is.null,coldlion_import_po.not.is.null,coldlion_unmatched.is.true")
        .limit(1000);
      if (error) throw error;
      return buildTriageItems(data ?? []);
    },
  });
}

/** Open Google OrderList lines with the same SKU, for linking an unmatched ColdLion line. */
export function useColdLionLinkCandidates(sku: string | null) {
  return useQuery({
    queryKey: ["coldlion-triage-candidates", sku],
    enabled: Boolean(sku),
    queryFn: async () => {
      if (!sku) return [];
      const { data, error } = await orderListTable()
        .select<string, TriageRow>(TRIAGE_SELECT)
        .eq("sku", sku)
        .not("google_source_id", "is", null)
        .is("coldlion_source_id", null)
        .is("line_voided_at", null)
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useResolveColdLionTriage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { line: string; action: TriageAction; target?: string | null }) => {
      const { data, error } = await supabase.rpc("resolve_coldlion_triage", {
        p_line: input.line,
        p_action: input.action,
        p_target: nullableArg(input.target ?? null),
      });
      if (error) throw error;
      return String(data ?? "Done.");
    },
    onSuccess: (message) => {
      toast.success(message);
      void queryClient.invalidateQueries({ queryKey: COLDLION_TRIAGE_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["coldlion-triage-candidates"] });
      void queryClient.invalidateQueries({ queryKey: ORDER_LIST_SUMMARY_QUERY_KEY });
    },
    onError: (error: Error) => {
      toast.error(error.message);
      void queryClient.invalidateQueries({ queryKey: COLDLION_TRIAGE_QUERY_KEY });
    },
  });
}

/** Load the complete, current line before opening the existing order editor. */
export function useColdLionTriageEditRow(lineId: string | null) {
  return useQuery({
    meta: { showsOwnError: true },
    queryKey: ["coldlion-triage-edit", lineId],
    enabled: Boolean(lineId),
    staleTime: 0,
    // The editor initializes its form once, so each opening needs a fresh row.
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      if (!lineId) throw new Error("Choose an order line first.");
      const { data, error } = await orderListTable()
        .select<string, OrderListRow>(ORDER_LIST_SELECT)
        .eq("order_line_id", lineId)
        .single();
      if (error) throw error;
      return data;
    },
  });
}
