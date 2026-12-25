import type { ColumnState } from "ag-grid-community";

import type { Json } from "@/integrations/supabase/types";
import type { SavedView } from "./types";

type StoredView = Omit<SavedView, "column_state" | "filter_model"> & { column_state: Json; filter_model: Json };

function isColumnState(value: Json): value is ColumnState & { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof value.colId === "string";
}

/** Check a stored view. A damaged column layout or filter becomes null, so the grid keeps its own. */
export function toSavedView(view: StoredView): SavedView {
  const { column_state, filter_model } = view;
  return {
    ...view,
    column_state: Array.isArray(column_state) ? column_state.filter(isColumnState) : null,
    filter_model: typeof filter_model === "object" && !Array.isArray(filter_model) ? filter_model : null,
  };
}
