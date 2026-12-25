import type { ColDef } from "ag-grid-community";
import { toast } from "sonner";
import { depthCellText, depthEditorValues, resolveDepthText, validateDepthChange } from "@/lib/style-tracker-depth";
import { cn } from "@/lib/utils";
import { DescriptionBuilderEditor, RfqGroupCell, RowNumberCell, RowNumberHeader } from "./cells";
import { buildUpdate, dateValue, displayValueFor, googleDateDisplay, isColdLionDescription, matchStatusExplanation, normalized, numberValue, statusFor, validateDescriptionSelection, valueFor, yesNoValue } from "./helpers";
import type { SheetColumn, StyleRow } from "./types";
import type { StyleOptions } from "./useStyleOptions";

/**
 * The Master Data grid's columns: how each cell shows, edits and accepts a value.
 * Build it inside a memo: the grid rebuilds its columns whenever it is handed new ones.
 */
export function buildStyleColumnDefs({ columns, isAdmin, options, onDeleteRow }: {
  columns: SheetColumn[];
  isAdmin: boolean;
  options: StyleOptions;
  onDeleteRow: (row: StyleRow) => void;
}): ColDef<StyleRow>[] {
  return [
    {
      field: "source_row_number",
      headerName: "#",
      width: 96,
      pinned: "left",
      editable: false,
      filter: "agNumberColumnFilter",
      suppressFillHandle: true,
      cellRenderer: RowNumberCell,
      cellRendererParams: { canDeleteRow: isAdmin, onDeleteRow },
      headerComponent: RowNumberHeader,
    },
    {
      colId: "match",
      headerName: "Match",
      width: 112,
      pinned: "left",
      editable: false,
      filter: true,
      suppressFillHandle: true,
      valueGetter: (params) => params.data?.match_status ?? "unmatched",
      cellRenderer: (params: { data?: StyleRow }) => (
        <span
          title={matchStatusExplanation(params.data) ?? undefined}
          className={cn(
            "inline-flex max-w-full items-center rounded px-1.5 py-0.5 text-[10px] font-medium",
            params.data?.match_status === "matched" && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
            params.data?.match_status === "partial" && "bg-amber-500/15 text-amber-700 dark:text-amber-300",
            params.data?.match_status === "needs_review" && "bg-destructive/15 text-destructive",
            (!params.data?.match_status || params.data.match_status === "unmatched") && "bg-muted text-muted-foreground",
          )}
        >
          {params.data?.match_status === "matched" ? "Linked" : params.data?.match_status === "partial" ? "Partial" : params.data?.match_status === "needs_review" ? "Review" : "Unlinked"}
        </span>
      ),
    },
    {
      colId: "rfq_group",
      headerName: "RFQ Group",
      width: 220,
      editable: false,
      filter: true,
      sortable: true,
      suppressFillHandle: true,
      valueGetter: (params) => params.data?.rfq_groups?.[0]?.name ?? null,
      filterValueGetter: (params) => params.data?.rfq_groups?.map((group) => group.name).join(" | ") ?? "",
      cellRenderer: RfqGroupCell,
    },
    ...columns.map((column): ColDef<StyleRow> => ({
      colId: column.letter,
      headerName: column.header,
      headerTooltip: column.headerTooltip ?? `${column.letter}: ${column.header}`,
      width: column.width ?? 140,
      pinned: column.pinned,
      hide: column.hide,
      editable: (params) => isAdmin &&
        column.typedField !== "license_status" &&
        (column.typedField !== "description" || Boolean(options.sizes)) &&
        (column.optionKind !== "depth" || Boolean(options.depths)) &&
        !isColdLionDescription(params.data, column),
      cellEditor:
        column.date
          ? "agDateStringCellEditor"
          : column.number
          ? "agNumberCellEditor"
          : column.yesNo
          ? "agRichSelectCellEditor"
          : column.typedField === "description"
          ? DescriptionBuilderEditor
          : column.optionKind || column.typedField === "customer" || column.typedField === "licensor" || column.typedField === "designer"
            ? "agRichSelectCellEditor"
            : undefined,
      // Depth choices depend on the row (its own retired value stays listed), so
      // the editor is chosen per row; cellEditorParams cannot be a function.
      cellEditorSelector: column.optionKind === "depth"
        ? (params) => ({
            component: "agRichSelectCellEditor",
            params: {
              values: depthEditorValues(options.depths ?? [], params.data?.staged_product_depth_id),
              allowTyping: true,
              filterList: true,
              highlightMatch: true,
              searchType: "matchAny",
              formatValue: (depthId: string) => options.depthLabels.get(depthId) ?? params.data?.staged_product_depth_label ?? depthId,
            },
          })
        : undefined,
      cellEditorPopup: column.typedField === "description" ? true : undefined,
      cellEditorPopupPosition: column.typedField === "description" ? "under" : undefined,
      cellEditorParams:
        column.optionKind === "depth"
          ? undefined
          : column.typedField === "description"
          ? { options: options.description }
          : column.yesNo
          ? { values: ["Yes", "No"] }
          : column.optionKind || column.typedField === "customer" || column.typedField === "licensor" || column.typedField === "designer"
          ? {
              values:
                (column.optionKind ?? column.typedField) === "customer"
                  ? (options.customers ?? []).map((option) => option.id)
                  : (column.optionKind ?? column.typedField) === "licensor"
                    ? options.licensors ?? []
                    : (column.optionKind ?? column.typedField) === "factory"
                      ? options.factories ?? []
                      : (column.optionKind ?? column.typedField) === "packagingType"
                        ? options.packagingTypes ?? []
                      : options.designers ?? [],
              allowTyping: (column.optionKind ?? column.typedField) !== "designer",
              filterList: true,
              highlightMatch: true,
              searchType: "matchAny",
              formatValue: column.optionKind === "customer" ? (customerId: string) => options.customerById.get(customerId) ?? customerId : undefined,
            }
          : undefined,
      filter: column.date ? "agDateColumnFilter" : true,
      cellDataType: column.date ? "dateString" : column.number ? "number" : undefined,
      valueFormatter: column.date
        ? (params) => googleDateDisplay(params.value)
        : column.optionKind === "depth"
          ? (params) => depthCellText(params.data, options.depthLabels)
          : undefined,
      sortable: true,
      resizable: true,
      valueGetter: (params) =>
        column.date
          ? dateValue(valueFor(params.data, column))
          : column.yesNo
          ? yesNoValue(valueFor(params.data, column))
          : column.number
          ? numberValue(valueFor(params.data, column))
          : column.optionKind === "depth"
          ? params.data?.staged_product_depth_id ?? null
          : column.optionKind === "customer"
          ? params.data?.customer_id ?? null
          : column.optionKind === "designer"
            ? displayValueFor(params.data, column)
            : valueFor(params.data, column),
      filterValueGetter: column.optionKind === "depth"
        ? (params) => depthCellText(params.data, options.depthLabels)
        : column.optionKind === "customer" || column.optionKind === "designer" ? (params) => displayValueFor(params.data, column) : undefined,
      cellRenderer: column.linkKind
        ? (params: { data?: StyleRow }) => {
            const status = statusFor(params.data, column);
            return (
              <div className="flex h-full min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate">{String(displayValueFor(params.data, column) ?? "")}</span>
                {status && (
                  <span
                    className={cn(
                      "h-1.5 w-1.5 shrink-0 rounded-full",
                      status === "matched" && "bg-emerald-500",
                      status === "needs_review" && "bg-destructive",
                      status === "unmatched" && "bg-muted-foreground/35",
                    )}
                  />
                )}
              </div>
            );
          }
        : undefined,
      valueSetter: (params) => {
        if (!params.data || !isAdmin || column.typedField === "license_status") return false;
        if (column.optionKind === "depth") {
          const depths = options.depths ?? [];
          const raw = params.newValue == null ? "" : String(params.newValue).trim();
          let nextId: string | null = raw || null;
          if (raw && !depths.some((option) => option.id === raw) && raw !== params.data.staged_product_depth_id) {
            const resolved = resolveDepthText(raw, depths, options.depthLabels);
            if ("error" in resolved) {
              toast.error("Depth not saved", { description: resolved.error });
              return false;
            }
            nextId = resolved.id;
          }
          const depthError = validateDepthChange(nextId, params.data.staged_product_depth_id, depths);
          if (depthError) {
            toast.error("Depth not saved", { description: depthError });
            return false;
          }
          if (nextId === (params.data.staged_product_depth_id ?? null)) return false;
          const option = depths.find((item) => item.id === nextId);
          params.data.staged_product_depth_id = nextId;
          params.data.staged_product_depth_label = option?.label ?? null;
          params.data.staged_product_depth_selectable = option ? option.selectable : null;
          return true;
        }
        if (column.typedField === "description") {
          const validationError = validateDescriptionSelection(params.newValue, options.description, params.oldValue);
          if (validationError) {
            toast.error("Description is incomplete", { description: validationError });
            return false;
          }
        }
        if (column.typedField === "designer") {
          const oldValue = String(params.oldValue ?? "").trim();
          const newValue = String(params.newValue ?? "").trim();
          if (newValue && normalized(newValue) !== normalized(oldValue) && !options.designerKeys.has(normalized(newValue))) {
            toast.error("Choose a designer from the creative designer list");
            return false;
          }
        }
        if (column.optionKind === "packagingType") {
          const oldValue = String(params.oldValue ?? "").trim();
          const newValue = String(params.newValue ?? "").trim();
          if (newValue && normalized(newValue) !== normalized(oldValue) && !options.packagingTypeKeys.has(normalized(newValue))) {
            toast.error("Choose a packaging type from the shared Packaging Types list");
            return false;
          }
        }
        const payload = buildUpdate(params.data, column, params.newValue);
        params.data.row_data = payload.row_data;
        if (column.optionKind === "customer") {
          params.data.customer_id = payload.customer_id ?? null;
          params.data.customer = null;
          params.data.canonical_customer_name = payload.customer_id ? options.customerById.get(payload.customer_id) ?? null : null;
        }
        if (column.typedField) (params.data[column.typedField] as unknown) = payload[column.typedField];
        if (column.optionKind === "designer") params.data.canonical_designer_name = payload.designer ?? null;
        return true;
      },
    })),
  ];
}
