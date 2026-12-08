/**
 * Master Data staged Product Depth (#1273).
 *
 * A row's Depth is stored as a canonical `core.product_depth` id in
 * `public.style_tracker_rows.staged_product_depth_id` and read back through
 * `api.style_tracker_staged_product_depth` by loaded row ids. New choices must
 * be active; a retired Depth already on a row stays visible on that row.
 */

export type DepthOption = {
  id: string;
  code: string | null;
  label: string;
  selectable: boolean;
};

export type StagedDepth = {
  tracker_row_id: string;
  product_depth_id: string;
  label: string;
  selectable: boolean;
};

export type DepthFields = {
  staged_product_depth_id?: string | null;
  staged_product_depth_label?: string | null;
  staged_product_depth_selectable?: boolean | null;
  /** Current Depth text on the linked DesignFlow item, when the row links to exactly one. */
  designflow_depth?: string | null;
};

export type ItemDepth = { tracker_row_id: string; item_id_pk: number | null; designflow_depth: string | null };

export type DepthTransferResult = {
  tracker_row_id: string;
  outcome: "transferred" | "already_set" | "conflict" | "not_linked" | "item_not_found" | "item_ambiguous" | "nothing_staged" | "failed";
  item_id_pk: number | null;
  item_number: string | null;
  staged_depth: string | null;
  designflow_depth: string | null;
  error_message?: string | null;
};

/** DesignFlow keeps 0 / 0.00 for "no Depth" on legacy items. */
export function isBlankItemDepth(value: string | null | undefined) {
  const text = String(value ?? "").trim();
  return !text || /^0*(\.0*)?$/.test(text);
}

/** Attach the linked DesignFlow item's Depth text by row id. */
export function attachItemDepths<T extends { id: string }>(rows: T[], items: ItemDepth[]): (T & DepthFields)[] {
  const byRow = new Map(items.map((item) => [item.tracker_row_id, item.designflow_depth]));
  return rows.map((row) => ({ ...row, designflow_depth: byRow.get(row.id) ?? null }));
}

/** One toast line per transfer outcome worth telling staff about; null when silent. */
export function depthTransferMessage(result: DepthTransferResult): { level: "success" | "warning"; text: string } | null {
  const item = result.item_number ? `DesignFlow item ${result.item_number}` : "the DesignFlow item";
  switch (result.outcome) {
    case "transferred":
      return { level: "success", text: `Depth ${result.staged_depth} copied to ${item}.` };
    case "conflict":
      return { level: "warning", text: `${item} already has Depth ${result.designflow_depth}. Master Data keeps ${result.staged_depth} until one of them changes.` };
    case "item_ambiguous":
      return { level: "warning", text: `More than one DesignFlow item uses ${result.item_number}; Depth was not copied.` };
    case "item_not_found":
      return { level: "warning", text: `No DesignFlow item found for ${result.item_number}; Depth stays in Master Data.` };
    case "failed":
      return { level: "warning", text: `Depth could not be copied to ${item}; it stays in Master Data.` };
    default:
      return null;
  }
}

/** Ids per read: keeps each lookup URL short while loading 1,000-row batches. */
export const STAGED_DEPTH_ID_CHUNK = 150;

export function chunkIds(ids: string[], size = STAGED_DEPTH_ID_CHUNK) {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) chunks.push(ids.slice(index, index + size));
  return chunks;
}

/** Attach staged Depth fields to rows; rows without a staged Depth get nulls. */
export function attachStagedDepths<T extends { id: string }>(rows: T[], staged: StagedDepth[]): (T & DepthFields)[] {
  const byRow = new Map(staged.map((item) => [item.tracker_row_id, item]));
  return rows.map((row) => {
    const depth = byRow.get(row.id);
    return {
      ...row,
      staged_product_depth_id: depth?.product_depth_id ?? null,
      staged_product_depth_label: depth?.label ?? null,
      staged_product_depth_selectable: depth ? depth.selectable : null,
    };
  });
}

/**
 * Display text per Depth id. Seven labels repeat in the shared list, so a
 * repeated label carries its code to keep the two choices distinguishable.
 */
export function depthDisplayLabels(options: DepthOption[]) {
  const counts = new Map<string, number>();
  for (const option of options) counts.set(option.label, (counts.get(option.label) ?? 0) + 1);
  return new Map(options.map((option) => [
    option.id,
    (counts.get(option.label) ?? 0) > 1 && option.code ? `${option.label} (code ${option.code})` : option.label,
  ]));
}

/**
 * Cell text for a row. A staged choice wins (marked when retired, and when the
 * linked item holds a different Depth); otherwise the linked item's Depth shows.
 */
export function depthCellText(row: DepthFields | undefined, labels: Map<string, string>) {
  const id = row?.staged_product_depth_id;
  const itemDepth = isBlankItemDepth(row?.designflow_depth) ? "" : String(row?.designflow_depth).trim();
  if (!id) return itemDepth;
  const label = labels.get(id) ?? row?.staged_product_depth_label ?? id;
  const text = row?.staged_product_depth_selectable === false ? `${label} (inactive)` : label;
  const stagedLabel = (row?.staged_product_depth_label ?? label).trim().toLocaleLowerCase();
  return itemDepth && itemDepth.toLocaleLowerCase() !== stagedLabel ? `${text} (DesignFlow has ${itemDepth})` : text;
}

/** Editor choices: active Depths, plus the row's own retired Depth so it stays visible. */
export function depthEditorValues(options: DepthOption[], currentId: string | null | undefined) {
  const values = options.filter((option) => option.selectable).map((option) => option.id);
  if (currentId && !values.includes(currentId)) values.unshift(currentId);
  return values;
}

/** Returns an error message, or null when the change may be saved. */
export function validateDepthChange(nextId: string | null | undefined, previousId: string | null | undefined, options: DepthOption[]) {
  if (!nextId || nextId === previousId) return null;
  return options.some((option) => option.id === nextId && option.selectable)
    ? null
    : "Choose an active Depth from the shared Depth list.";
}

/** Resolve a typed Depth (bulk edit) to one active id, refusing ambiguous labels. */
export function resolveDepthText(text: string, options: DepthOption[], labels: Map<string, string>) {
  const wanted = text.trim().toLocaleLowerCase();
  if (!wanted) return { id: null as string | null };
  const active = options.filter((option) => option.selectable);
  const byDisplay = active.filter((option) => (labels.get(option.id) ?? option.label).toLocaleLowerCase() === wanted);
  const matches = byDisplay.length ? byDisplay : active.filter((option) => option.label.toLocaleLowerCase() === wanted);
  if (matches.length === 1) return { id: matches[0].id };
  if (matches.length > 1) return { error: `More than one active Depth is labelled "${text.trim()}"; include its code, e.g. "${labels.get(matches[0].id)}".` };
  return { error: "The requested Depth is not in the shared Depth list." };
}
