import { useCallback } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { chunkIds, depthTransferMessage, validateDepthChange } from "@/lib/style-tracker-depth";
import { refreshStyleTrackerBridgeWithRetry, StyleRowSavedBridgeRefreshError } from "@/lib/style-tracker-save";
import { refreshBridgeWithMeasurement, transferStagedDepths } from "./api";
import type { configs } from "./columns";
import { buildUpdate, normalized } from "./helpers";
import type { SheetColumn, StyleRow } from "./types";
import type { StyleOptions } from "./useStyleOptions";
import { INSTANT_ROW_LIMIT, type useStyleRows } from "./useStyleRows";

const DELETE_ROW_MUTATION_KEY = ["style-row-delete"];

/** Everything that changes Master Data rows one at a time: edit a cell, add rows, delete a row. */
export function useStyleRowChanges({ active, options, styleRows }: {
  active: (typeof configs)[number];
  options: StyleOptions;
  styleRows: ReturnType<typeof useStyleRows>;
}) {
  const { refreshEditedRow, showAddedRow, hideDeletedRow, reloadAfterOwnChange } = styleRows;
  const queryClient = useQueryClient();

  /**
   * Carry staged Depth onto linked DesignFlow items (#1273). The database decides:
   * unlinked rows keep their staged choice, a different item Depth is a conflict.
   * A transfer failure never undoes the Master Data save.
   */
  const carryDepthToDesignFlow = useCallback(async (rowIds: string[]) => {
    try {
      const results = (await Promise.all(chunkIds(rowIds, 500).map((ids) => transferStagedDepths(ids)))).flat();
      for (const result of results) {
        const message = depthTransferMessage(result);
        if (message?.level === "success") toast.success(message.text);
        else if (message) toast.warning(message.text);
      }
    } catch (error) {
      toast.warning("Depth saved in Master Data; copying it to DesignFlow failed", { description: (error as Error).message });
    }
  }, []);

  const updateCell = useMutation({
    mutationFn: async ({ row, column, value }: { row: StyleRow; column: SheetColumn; value: unknown }) => {
      if (column.typedField === "designer") {
        const nextValue = String(value ?? "").trim();
        if (nextValue && !options.designerKeys.has(normalized(nextValue))) {
          throw new Error("Choose a designer from the creative designer list.");
        }
      }
      if (column.optionKind === "packagingType") {
        const nextValue = String(value ?? "").trim();
        if (nextValue && !options.packagingTypeKeys.has(normalized(nextValue))) {
          throw new Error("Choose a packaging type from the shared Packaging Types list.");
        }
      }
      if (column.optionKind === "depth") {
        const nextId = value ? String(value) : null;
        const depthError = validateDepthChange(nextId, row.staged_product_depth_id, options.depths ?? []);
        if (depthError) throw new Error(depthError);
        const { error } = await supabase.from("style_tracker_rows").update({ staged_product_depth_id: nextId }).eq("id", row.id);
        if (error) throw error;
        if (nextId) await carryDepthToDesignFlow([row.id]);
        return;
      }
      const { error } = await supabase.from("style_tracker_rows").update(buildUpdate(row, column, value)).eq("id", row.id);
      if (error) throw error;
      await refreshStyleTrackerBridgeWithRetry(refreshBridgeWithMeasurement);
      // The edit may have just linked the row (SKU, Description): carry its staged Depth.
      if (row.staged_product_depth_id) await carryDepthToDesignFlow([row.id]);
    },
    onSettled: async (_data, _error, { row }) => {
      await refreshEditedRow(row.id, row.source_sheet).catch(() => {
        toast.error("Could not refresh the changed row", { description: "Refresh to load its latest values." });
      });
      void queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
    },
    onError: (error) => {
      if (error instanceof StyleRowSavedBridgeRefreshError) {
        toast.warning("Style row saved; linked item data is still refreshing", { description: error.message });
        return;
      }
      toast.error("Could not save style row", { description: error.message });
    },
  });

  const addRow = useMutation({
    mutationFn: async (count: number) => {
      const { data, error } = await supabase.rpc("add_style_tracker_rows", {
        p_source_sheet: active.name,
        p_tracker_type: active.trackerType,
        p_count: count,
      });
      if (error) throw error;
      return data ?? [];
    },
    onSuccess: (added, count) => {
      toast.success(count === 1 ? "Row added" : `${count} rows added`);
      reloadAfterOwnChange("INSERT", added.map((row) => row.id));
      if (added.length <= INSTANT_ROW_LIMIT) for (const row of added) showAddedRow(row.id, row.source_sheet);
    },
    onError: (error) => toast.error("Could not add row", { description: error.message }),
  });

  const { mutate: deleteRow } = useMutation({
    mutationKey: DELETE_ROW_MUTATION_KEY,
    mutationFn: async (row: StyleRow) => {
      const { data, error } = await supabase.rpc("delete_style_tracker_rows", { p_row_ids: [row.id] });
      if (error) throw error;
      return (data ?? [{ deleted_count: 0, skipped_count: 0 }])[0] as { deleted_count: number; skipped_count: number };
    },
    onSuccess: (result, row) => {
      if (result.skipped_count > 0) {
        toast.warning("Row was not deleted", { description: "Only rows created here in Master Data can be deleted." });
        return;
      }
      toast.success("Row deleted");
      hideDeletedRow(row.id, row.source_sheet);
      reloadAfterOwnChange("DELETE", [row.id]);
    },
    onError: (error) => toast.error("Could not delete row", { description: error.message }),
  });

  const requestDeleteRow = useCallback(
    (row: StyleRow) => {
      // Ask the client, not this render: the grid keeps this callback for a long time.
      if (queryClient.isMutating({ mutationKey: DELETE_ROW_MUTATION_KEY }) > 0) return;
      const sku = String(row.sku ?? "").trim();
      if (!confirm(`Delete this Master Data row${sku ? ` (${sku})` : ""}? This cannot be undone.`)) return;
      deleteRow(row);
    },
    [deleteRow, queryClient],
  );

  return { updateCell, addRow, requestDeleteRow, carryDepthToDesignFlow };
}
