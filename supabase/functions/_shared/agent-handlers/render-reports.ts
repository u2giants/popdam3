/**
 * Tells a real render failure from an agent quoting its own unsaved completion.
 * Used by the product and the style-guide render queues.
 */

// ── Route: complete-render ──────────────────────────────────────────

// When its success report gets a 5xx or no answer in time, the Windows agent next
// reports the same job as failed and quotes that. The render itself worked, so leave the job claimed:
// its lease expires and it is claimed again, up to the attempt limit.
export function quotesFailedCompletion(success: boolean, errorMsg: string | null | undefined): boolean {
  return !success && /^agent-api complete-(sg-)?render (returned 5\d\d\b|did not answer within )/.test(errorMsg ?? "");
}
