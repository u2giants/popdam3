import type { PdfExtractionLike } from "./style-guide-pdf-outcome";

/** Pages rendered and read per Indra process, so a long guide never sits in memory whole. */
export const INSIDE_PAGES_CHUNK = 12;

export interface InsidePagesDeps {
  /** Indra's Python, or null when it is not installed here. */
  indra: string | null;
  render: (firstPage: number, maxPages: number) => Promise<Buffer[]>;
  ocr: (indra: string, pngs: Buffer[]) => Promise<string[]>;
}

/**
 * processOne reads only the cover of a PDF with almost no stored text. A PDF read from
 * stored text ("pdf_text") already had every page read.
 */
export function needsInsidePages(result: PdfExtractionLike): boolean {
  return (result.page_count ?? 0) > 1 && result.extraction_method !== "pdf_text" && result.extraction_method !== "skipped";
}

/**
 * Adds the text of pages 2 onward with Indra (free). Never calls paid AI and never
 * throws: a failure keeps the text read so far and is named in extraction_error.
 */
export async function addInsidePages(cover: PdfExtractionLike, deps: InsidePagesDeps): Promise<PdfExtractionLike> {
  if (!needsInsidePages(cover)) return cover;
  const pageCount = cover.page_count as number;
  const texts: string[] = [];
  let problem: string | null = null;
  let next = 1;
  try {
    if (!deps.indra) throw new Error("Indra is not installed");
    while (next < pageCount) {
      const pngs = await deps.render(next, Math.min(INSIDE_PAGES_CHUNK, pageCount - next));
      if (pngs.length === 0) throw new Error("no page image");
      texts.push(...await deps.ocr(deps.indra, pngs));
      next += pngs.length;
    }
  } catch (error) {
    problem = `pages ${next + 1}-${pageCount} not read: ${(error as Error).message}`;
  }

  const inside = texts.map((text) => text.trim()).filter(Boolean).join("\n\n");
  return {
    ...cover,
    extraction_method: inside && cover.extraction_method !== "ai_vision" ? "ocr_text" : cover.extraction_method,
    extracted_text: [cover.extracted_text?.trim(), inside].filter(Boolean).join("\n\n") || null,
    extraction_error: [problem, cover.extraction_error].filter(Boolean).join("; ").slice(0, 500) || null,
  };
}
