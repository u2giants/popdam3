import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { suggestAssortmentDescription } from "@/lib/assortment-description";
import {
  parseBuySheetGrid,
  readBuySheetGrid,
  sha256Hex,
  type BuySheetGrid,
  type BuySheetParse,
} from "@/lib/buy-sheet-import";

type ResultLine = {
  sku: string;
  delivery_date: string;
  quantity: number;
  group: string;
  outcome: "new" | "updated" | "unchanged" | "held" | "skipped" | "revision";
  reason: string | null;
  order_number: string | null;
  previous_quantity: number | null;
  item_match: string;
};

type ImportResult = {
  applied: boolean;
  import_id: string | null;
  customer: string;
  counts: Record<string, number> | null;
  unmatched_styles: string[];
  lines: ResultLine[];
};

function revisionCount(result: ImportResult) {
  return result.counts?.revision || result.lines.filter((line) => line.outcome === "revision").length;
}

type Props = {
  open: boolean;
  onClose: () => void;
  onApplied: () => void;
  customerOptions: Array<{ id: string; label: string }>;
};

const OUTCOME_LABEL: Record<ResultLine["outcome"], string> = {
  new: "New",
  updated: "Updated",
  unchanged: "Unchanged",
  held: "Held",
  skipped: "No quantity",
  revision: "Revision",
};

/** Raw sheet, kept with the import: formulas as text, values as written. */
function rawSheet(sheetName: string, grid: BuySheetGrid) {
  return {
    sheet: sheetName,
    rows: grid.map((row) => (row ?? []).map((c) => (c != null && typeof c === "object" ? `=${c.formula}` : c ?? null))),
  };
}

export function BuySheetImportDialog({ open, onClose, onApplied, customerOptions }: Props) {
  const customer = useMemo(
    () => customerOptions.find((c) => c.label.trim().toLowerCase() === "burlington")?.id ?? "",
    [customerOptions],
  );
  const [file, setFile] = useState<{ name: string; sha: string; sheetName: string; grid: BuySheetGrid } | null>(null);
  const [parsed, setParsed] = useState<BuySheetParse | null>(null);
  const [masterSkus, setMasterSkus] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const request = useRef(0);
  const [previewDirty, setPreviewDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [itemInfo, setItemInfo] = useState<Record<string, { itemDescription: string | null; licensor: string | null }>>({});

  const [itemNotice, setItemNotice] = useState<"loading" | "unavailable" | null>(null);

  // Item Master details for the sheet's styles, for the assortment description suggestion.
  // sku_normalized is lower-case in api.dam_order_list.
  useEffect(() => {
    const skus = [...new Set((parsed?.lines ?? []).map((l) => l.sku.trim().toLowerCase()))];
    setItemInfo({});
    setItemNotice(skus.length ? "loading" : null);
    if (!skus.length) return;
    let cancelled = false;
    async function loadDetails() {
      const info: typeof itemInfo = {};
      try {
        for (let start = 0; start < skus.length; start += 8) {
          await Promise.all(skus.slice(start, start + 8).map(async (sku) => {
            const { data, error } = await (supabase as any).schema("api").from("dam_order_list")
              .select("item_description,master_data_licensor")
              .eq("sku_normalized", sku).not("item_id", "is", null)
              .order("item_description", { nullsFirst: false })
              .order("master_data_licensor", { nullsFirst: false })
              .order("order_line_id").limit(1);
            if (error) throw error;
            if (data?.[0]) info[sku] = { itemDescription: data[0].item_description, licensor: data[0].master_data_licensor };
          }));
          if (cancelled) return;
        }
        setItemInfo(info);
        setItemNotice(null);
      } catch {
        if (!cancelled) setItemNotice("unavailable");
      }
    }
    void loadDetails();
    return () => { cancelled = true; };
  }, [parsed]);

  const assortments = useMemo(() => {
    const groups = new Map<string, NonNullable<typeof parsed>["lines"]>();
    for (const l of parsed?.lines ?? []) if (l.quantity > 0) groups.set(l.group, [...(groups.get(l.group) ?? []), l]);
    return [...groups.entries()].sort().map(([group, lines]) => ({
      group,
      skus: lines.map((l) => l.sku),
      description: suggestAssortmentDescription(lines.map((l) => ({
        sku: l.sku,
        sheetDescription: l.description,
        ...(itemInfo[l.sku.trim().toLowerCase()] ?? {}),
      }))),
    }));
  }, [parsed, itemInfo]);

  const reset = () => {
    request.current++;
    setBusy(false);
    setPreviewDirty(false);
    setFile(null);
    setParsed(null);
    setPreview(null);
    setMasterSkus({});
    setError(null);
  };

  const call = async (apply: boolean, skus = masterSkus): Promise<ImportResult> => {
    if (!file || !parsed) throw new Error("Choose a buy sheet first.");
    const { data, error: rpcError } = await (supabase.rpc as any)("import_dam_buy_sheet", {
      p_customer_id: customer,
      p_file_name: file.name,
      p_file_sha256: file.sha,
      p_raw_sheet: apply ? { ...rawSheet(file.sheetName, file.grid), header_fields: parsed.headerFields } : {},
      p_lines: parsed.lines,
      p_master_skus: Object.fromEntries(Object.entries(skus).map(([k, v]) => [k, v.trim().toUpperCase()]).filter(([, v]) => v)),
      p_apply: apply,
    });
    if (rpcError) throw rpcError;
    return data as ImportResult;
  };

  const runPreview = async () => {
    const id = ++request.current;
    setBusy(true);
    setError(null);
    try {
      const result = await call(false);
      if (id !== request.current) return;
      setPreview(result);
      setPreviewDirty(false);
    } catch (e: any) {
      if (id === request.current) setError(e?.message ?? String(e));
    } finally {
      if (id === request.current) setBusy(false);
    }
  };

  const onFile = async (picked: File | undefined) => {
    reset();
    if (!picked) return;
    const id = request.current;
    setBusy(true);
    try {
      const bytes = await picked.arrayBuffer();
      const [{ sheetName, grid }, sha] = await Promise.all([readBuySheetGrid(bytes), sha256Hex(bytes)]);
      const result = parseBuySheetGrid(grid);
      if (id !== request.current) return;
      setFile({ name: picked.name, sha, sheetName, grid });
      setParsed(result);
    } catch (e: any) {
      if (id === request.current) setError(e?.message ?? String(e));
    } finally {
      if (id === request.current) setBusy(false);
    }
  };

  const apply = async () => {
    if (busy || importBlockedReason !== null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await call(true);
      setPreview(result);
      if (revisionCount(result) > 0) return;
      if (!result.applied) {
        setError("The buy sheet was not imported.");
        return;
      }
      const c = result.counts ?? {};
      toast.success(`Buy sheet imported: ${c.new ?? 0} new, ${c.updated ?? 0} updated, ${c.held ?? 0} held.`);
      onApplied();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  // Only a held pack needs a master SKU; a typed one stays visible so it can be corrected.
  const needsMasterSku = (group: string) =>
    Object.prototype.hasOwnProperty.call(masterSkus, group) || (preview?.lines ?? []).some((l) => l.group === group && l.outcome === "held");

  const counts = preview?.counts ?? {};
  const revisions = preview ? revisionCount(preview) : 0;
  const isRevision = revisions > 0;
  const importBlockedReason = busy ? null
    : !file ? "Choose the HFC buy sheet file first."
    : !parsed ? "This file could not be read as a buy sheet (see the message above)."
    : !customer ? "Burlington is missing from the customer list."
    : !preview ? "Press Preview first. Import unlocks once the preview shows what will change."
    : previewDirty ? "Press Preview to check the changed master SKUs before importing."
    : isRevision ? "Import is stopped because this sheet revises one already imported (see the red note above)."
    : preview.applied ? "This sheet is imported."
    : (counts.new ?? 0) + (counts.updated ?? 0) === 0
      ? (counts.held ?? 0) > 0
        ? "Nothing to import yet: type each pack's master SKU (assortment #) from JamieLynn in the boxes above, then press Preview."
        : "Nothing to import: every line on this sheet is already in OrderList with the same quantities."
    : null;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { reset(); onClose(); } }}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import Burlington buy sheet (HFC)</DialogTitle>
          <DialogDescription>
            Upload a bulk buy sheet (Burlington purchase order worksheet). You see a preview first; nothing changes until you
            press Import. Each style and delivery becomes one OrderList line. A sheet that revises one already imported is stopped.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-3 text-sm">
          <p>Customer: Burlington</p>
          {!customer && (
            <p role="alert" className="text-destructive">
              Burlington is missing from the customer list, so the buy sheet cannot be imported. Tell Albert.
            </p>
          )}
          <label className="flex flex-col gap-1">
            Buy sheet (.xlsx)
            <Input aria-label="Buy sheet file" disabled={busy} type="file" accept=".xlsx" onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          <Button type="button" disabled={!parsed || !customer || busy} onClick={() => void runPreview()}>
            Preview
          </Button>
        </div>

        {parsed && (
          <p className="text-sm text-muted-foreground">
            {parsed.itemRowCount} styles, {parsed.lines.filter((l) => l.quantity > 0).length} style-deliveries.{" "}
            {parsed.deliveries.map((d) => `${d.date}: ${(parsed.totalsByDelivery[d.date] ?? 0).toLocaleString()} units`).join(" · ")}
          </p>
        )}

        {error && <div className="rounded border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive">{error}</div>}

        {preview && (
          <div className="space-y-3 text-sm">
            <p className="font-medium">
              {preview.applied && !isRevision ? "Imported" : "Preview"}: {counts.new ?? 0} new · {counts.updated ?? 0} updated · {counts.unchanged ?? 0} unchanged ·{" "}
              {counts.held ?? 0} held · {revisions} revision · {preview.unmatched_styles.length} styles not linked to Item Master
            </p>
            {isRevision && (
              <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 p-2 text-destructive">
                Stop: this sheet revises a buy sheet that was already imported ({revisions} {revisions === 1 ? "line" : "lines"}). Revised buy sheets
                are not supported yet, so nothing can be imported. Do not enter the changes by hand; report this sheet to
                Albert.
              </div>
            )}
            {preview.unmatched_styles.length > 0 && (
              <p className="text-amber-700">Not linked to Item Master (fix the style, then re-import): {preview.unmatched_styles.join(", ")}</p>
            )}

            {assortments.length > 0 && (
              <div className="space-y-1 rounded border p-2">
                <p>For each pack with a Master SKU box: copy the description for JamieLynn, then type the master SKU (assortment #) she gives you. No PO # is needed; production POs are added later.</p>
                {itemNotice && <p role="status">{itemNotice === "loading" ? "Loading Item Master details…" : "Item Master details unavailable. Descriptions use the buy sheet only."}</p>}
                {assortments.map((a) => (
                  <div key={a.group} className="flex items-center gap-2 text-xs">
                    <span className="w-40 shrink-0">Ship {a.group.split("|")[0]}, pack {a.group.split("|")[1]}</span>
                    <code className="flex-1 rounded bg-muted px-1" title={a.skus.join(", ")}>{a.description}</code>
                    <Button type="button" size="sm" variant="outline" aria-label={`Copy description for ${a.group}`}
                      disabled={itemNotice === "loading"}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(a.description);
                          toast.success("Description copied");
                        } catch {
                          toast.error("Could not copy. Select the description and copy it by hand.");
                        }
                      }}>
                      Copy
                    </Button>
                    {needsMasterSku(a.group) && <Input
                      aria-label={`Master SKU for ${a.group}`}
                      placeholder="Master SKU"
                      className="h-8 w-36"
                      value={masterSkus[a.group] ?? ""}
                      disabled={busy || preview.applied}
                      onChange={(e) => {
                        const value = e.target.value;
                        setMasterSkus((prev) => ({ ...prev, [a.group]: value }));
                        setPreviewDirty(true);
                      }}
                    />}
                  </div>
                ))}
              </div>
            )}

            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b text-left">
                  <th className="p-1">Result</th><th className="p-1">Order</th><th className="p-1">Style</th><th className="p-1">Ship</th>
                  <th className="p-1 text-right">Qty</th><th className="p-1 text-right">Was</th><th className="p-1">Item Master</th><th className="p-1">Why</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.filter((l) => l.outcome !== "skipped").map((l) => (
                  <tr key={`${l.sku}|${l.delivery_date}|${l.group}|${l.order_number ?? ""}`} className="border-b">
                    <td className="p-1">{OUTCOME_LABEL[l.outcome]}</td>
                    <td className="p-1">{l.order_number ?? ""}</td>
                    <td className="p-1">{l.sku}</td>
                    <td className="p-1">{l.delivery_date}</td>
                    <td className="p-1 text-right">{l.quantity.toLocaleString()}</td>
                    <td className="p-1 text-right">{l.previous_quantity == null ? "" : Number(l.previous_quantity).toLocaleString()}</td>
                    <td className="p-1">{l.item_match === "matched" ? "linked" : l.item_match}</td>
                    <td className="p-1">{l.reason ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {importBlockedReason && (
          <p role="status" className="text-sm text-amber-700">Why Import is not available: {importBlockedReason}</p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => { reset(); onClose(); }}>Close</Button>
          <Button
            type="button"
            disabled={busy || importBlockedReason !== null}
            onClick={() => void apply()}
          >
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
