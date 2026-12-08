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
};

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

/** Cell text for a row: the label, marked when the stored Depth is retired. */
export function depthCellText(row: DepthFields | undefined, labels: Map<string, string>) {
  const id = row?.staged_product_depth_id;
  if (!id) return "";
  const label = labels.get(id) ?? row?.staged_product_depth_label ?? id;
  return row?.staged_product_depth_selectable === false ? `${label} (inactive)` : label;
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
