import type { CompleteStyleGuideCrawlReply } from "./common/agent-contract.js";

export type CompletionDisposition = "complete" | "continue" | "stop";

/** Legacy Edge responses contain only `{ok:true}` and remain complete/safe. */
export function completionDisposition(response: CompleteStyleGuideCrawlReply): CompletionDisposition {
  if (!response.state || response.state === "completed") return "complete";
  if (response.state === "reconciling" || response.state === "refreshing") return "continue";
  return "stop";
}

export function boundedRetryDelay(response: CompleteStyleGuideCrawlReply): number {
  const requested = Number(response.retry_after_ms ?? 1_000);
  if (!Number.isFinite(requested)) return 1_000;
  return Math.min(30_000, Math.max(250, requested));
}
