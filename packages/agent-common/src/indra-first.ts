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
