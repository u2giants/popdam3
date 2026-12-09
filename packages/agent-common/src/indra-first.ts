/**
 * Owner rule (Albert, 2026-12-08): "all PDFs should first be run through (free)
 * Indra and then if further processing is needed, run through (paid) ai."
 *
 * Paid AI vision may read a PDF page only after Indra itself read that page.
 * When Indra is missing or failed (tesseract.js stood in), the paid step is
 * held and the reason is recorded in extraction_error instead.
 */
export const PAID_AI_HELD_NO_INDRA =
  "paid AI held: Indra did not read this PDF (owner rule: Indra first)";

/** Null when paid AI may run; otherwise the reason it is held. */
export function paidAiHoldReason(indraRead: boolean): string | null {
  return indraRead ? null : PAID_AI_HELD_NO_INDRA;
}

/**
 * Owner rule (Albert, 2026-12-09): Indra reads every PDF, even one with plenty of
 * stored text, because a sheet can carry fields only as pictures or outlined
 * lettering. The stored text stays as-is (it is exact); only Indra lines whose
 * words are mostly absent from it are added after a marker line.
 */
export const INDRA_EXTRA_MARKER = "[Indra: text seen only in the page image]";
export const INDRA_SUPPLEMENT_MAX_PAGES = 12;

const words = (s: string): string[] => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Indra lines that add something the stored text lacks (more than half their words are new). */
export function indraOnlyLines(storedText: string, indraText: string): string[] {
  const known = new Set(words(storedText));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of indraText.split(/\r?\n/)) {
    const line = raw.trim();
    const w = words(line);
    if (w.length === 0 || line.length < 3) continue;
    const fresh = w.filter((x) => !known.has(x)).length;
    if (fresh * 2 <= w.length || seen.has(line)) continue;
    seen.add(line);
    out.push(line);
  }
  return out;
}

/** Stored text plus any Indra-only lines; `added` says whether Indra contributed. */
export function mergeStoredWithIndra(storedText: string, indraText: string): { text: string; added: boolean } {
  const extra = indraOnlyLines(storedText, indraText);
  if (extra.length === 0) return { text: storedText, added: false };
  return { text: `${storedText}\n${INDRA_EXTRA_MARKER}\n${extra.join("\n")}`, added: true };
}

/**
 * Indra pass over a PDF whose stored text was already enough. Never throws:
 * on any failure the stored text is kept and the reason returned.
 */
export async function supplementWithIndra(
  storedText: string,
  indra: string | null,
  renderPages: (maxPages: number) => Promise<Buffer[]>,
  ocrPages: (indra: string, pngs: Buffer[]) => Promise<string[]>,
): Promise<{ text: string; ocrEngine: "embedded" | "embedded+indra"; indraRead: boolean; error: string | null }> {
  if (!indra) return { text: storedText, ocrEngine: "embedded", indraRead: false, error: "indra: not installed" };
  try {
    const pngs = await renderPages(INDRA_SUPPLEMENT_MAX_PAGES);
    const indraText = (await ocrPages(indra, pngs)).join("\n");
    const merged = mergeStoredWithIndra(storedText, indraText);
    return { text: merged.text, ocrEngine: merged.added ? "embedded+indra" : "embedded", indraRead: true, error: null };
  } catch (e) {
    return { text: storedText, ocrEngine: "embedded", indraRead: false, error: `indra: ${(e as Error).message}`.slice(0, 500) };
  }
}

/** Render up to maxPages pages (2x, capped at 4000px) as PNGs. `mupdf` is the caller's loaded module. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function renderPdfPagesForIndra(mupdf: any, buffer: Buffer, maxPages: number): Buffer[] {
  const doc = mupdf.Document.openDocument(buffer, "application/pdf");
  const pngs: Buffer[] = [];
  try {
    const n = Math.min(doc.countPages(), maxPages);
    for (let p = 0; p < n; p++) {
      const page = doc.loadPage(p);
      const [x0, y0, x1, y1] = page.getBounds() as number[];
      const scale = Math.min(2, 4000 / Math.max(x1 - x0, y1 - y0, 1));
      const pixmap = page.toPixmap([scale, 0, 0, scale, 0, 0], mupdf.ColorSpace.DeviceRGB, false);
      pngs.push(Buffer.from(pixmap.asPNG() as Uint8Array));
      pixmap.destroy?.();
      page.destroy?.();
    }
  } finally {
    doc.destroy?.();
  }
  return pngs;
}
