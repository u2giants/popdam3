export const RENDER_MAX_POLL_MS = 15_000;

type PollOutcome = "skipped" | "empty" | "work";

/** The first four empty passes keep the busy interval. */
export function renderPollDelay(
  emptyPasses: number,
  busyMs: number,
  maxMs = RENDER_MAX_POLL_MS,
  random = Math.random,
): number {
  if (emptyPasses < 5) return busyMs;
  const delay = busyMs * 2 ** (emptyPasses - 4);
  // Spread out polling even at the cap, where upward jitter is unavailable.
  const wait = delay >= maxMs
    ? maxMs * (1 - 0.1 * random())
    : Math.min(maxMs, delay * (1 + 0.1 * random()));
  return Math.max(busyMs, Math.round(wait));
}

export function createRenderPollDelay(busyMs: number) {
  let emptyPasses = 0;
  return (outcome: PollOutcome): number => {
    if (outcome === "skipped") return busyMs;
    if (outcome === "work") emptyPasses = 0;
    else emptyPasses++;
    return renderPollDelay(emptyPasses, busyMs);
  };
}
