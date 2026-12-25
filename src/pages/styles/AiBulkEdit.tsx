import type { RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AgGridReact } from "ag-grid-react";
import { GridAiHelperDialog, type GridAiPlan } from "@/components/grid/GridAiHelperDialog";
import { supabase } from "@/integrations/supabase/client";
import { resolveDepthText } from "@/lib/style-tracker-depth";
import { refreshStyleTrackerBridgeWithRetry } from "@/lib/style-tracker-save";
import { refreshBridgeWithMeasurement } from "./api";
import type { configs } from "./columns";
import { buildUpdate, bulkDescriptionValue, isColdLionDescription, normalized, validateDescriptionSelection } from "./helpers";
import type { StyleRow } from "./types";
import type { StyleOptions } from "./useStyleOptions";

/** The AI helper: applies one approved value to every selected Master Data row. */
export function AiBulkEdit({ gridRef, active, options, selectedRowCount, carryDepthToDesignFlow }: {
  gridRef: RefObject<AgGridReact<StyleRow>>;
  active: (typeof configs)[number];
  options: StyleOptions;
  selectedRowCount: number;
  carryDepthToDesignFlow: (rowIds: string[]) => Promise<void>;
}) {
  const queryClient = useQueryClient();

  const applyAiBulkEdit = async (plan: GridAiPlan) => {
    const selectedRows = gridRef.current?.api.getSelectedRows() ?? [];
    const column = active.columns.find((item) => item.letter === plan.field);
    if (column?.typedField === "license_status") throw new Error("License Status is calculated and cannot be edited.");
    if (!column || !selectedRows.length) throw new Error("Select rows and an editable column first.");
    let value = plan.value;
    if (column.optionKind === "customer") {
      const match = (options.customers ?? []).find((option) => normalized(option.name) === normalized(String(value ?? "")));
      if (!match && value !== null && value !== "") throw new Error("The requested customer is not in the Customer list.");
      value = match?.id ?? null;
    }
    if (column.typedField === "designer" && value && !options.designerKeys.has(normalized(String(value)))) throw new Error("The requested designer is not in the Creative Designer list.");
    if (column.optionKind === "packagingType" && value && !options.packagingTypeKeys.has(normalized(String(value)))) throw new Error("The requested packaging type is not in the Packaging Types list.");
    if (column.optionKind === "depth") {
      if (!options.depths) throw new Error("Depth editing is paused until the shared Depth list loads.");
      const resolved = resolveDepthText(String(value ?? ""), options.depths, options.depthLabels);
      if ("error" in resolved) throw new Error(resolved.error);
      for (let index = 0; index < selectedRows.length; index += 10) {
        await Promise.all(selectedRows.slice(index, index + 10).map(async (row) => {
          const { error } = await supabase.from("style_tracker_rows").update({ staged_product_depth_id: resolved.id }).eq("id", row.id);
          if (error) throw error;
        }));
      }
      if (resolved.id) await carryDepthToDesignFlow(selectedRows.map((row) => row.id));
      await queryClient.invalidateQueries({ queryKey: ["style-rows", active.name] });
      return;
    }
    const editableRows = selectedRows.filter((row) => !isColdLionDescription(row, column));
    if (!editableRows.length) throw new Error("Description comes from ColdLion for linked lines and cannot be edited here.");
    const editingDescription = column.typedField === "description";
    if (editingDescription && !options.sizes) throw new Error("Description editing is paused until the shared Size list loads.");
    const updates = editableRows.map((row) => {
      const rowValue = editingDescription ? bulkDescriptionValue(value, options.description, row.description) : value;
      if (editingDescription) {
        const error = validateDescriptionSelection(rowValue, options.description, row.description);
        if (error) throw new Error(`Row ${row.source_row_number ?? row.id}: ${error}`);
      }
      return { row, rowValue };
    });
    for (let index = 0; index < updates.length; index += 10) {
      await Promise.all(updates.slice(index, index + 10).map(async ({ row, rowValue }) => {
        const { error } = await supabase.from("style_tracker_rows").update(buildUpdate(row, column, rowValue)).eq("id", row.id);
        if (error) throw error;
      }));
    }
    await refreshStyleTrackerBridgeWithRetry(refreshBridgeWithMeasurement);
    await queryClient.invalidateQueries({ queryKey: ["style-rows", active.name] });
    await queryClient.invalidateQueries({ queryKey: ["style-cell-audit"] });
  };

  return (
    <GridAiHelperDialog
      pageName="Master Data"
      selectedRowCount={selectedRowCount}
      fields={active.columns.filter((column) => column.typedField !== "license_status").map((column) => ({ key: column.letter, label: column.header }))}
      onApply={applyAiBulkEdit}
    />
  );
}
