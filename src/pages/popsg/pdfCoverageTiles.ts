export interface PopSGPdfCoverage {
  active_pdfs: number;
  skipped_too_large?: number;
  statuses: Record<"pending" | "claimed" | "extracted" | "failed" | "skipped", number>;
}

/** Every active PDF lands in exactly one tile after the first; unread files count as waiting. */
export function pdfCoverageTiles({ active_pdfs, skipped_too_large = 0, statuses }: PopSGPdfCoverage): [string, number][] {
  return [
    ["Active PDFs", active_pdfs],
    ["Extracted", statuses.extracted],
    ["Waiting", Math.max(0, active_pdfs - statuses.extracted - statuses.failed - statuses.skipped)],
    ["Failed", statuses.failed],
    ["Too large", skipped_too_large],
    ["No readable text", statuses.skipped - skipped_too_large],
  ];
}
