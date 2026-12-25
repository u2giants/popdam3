/**
 * Artwork often reaches PopDAM before its item reaches the ColdLion mirror, so the
 * file is saved without a licensor or property. Look recent ones up again
 * (popcre/designflow-frontend#836). The fill writes only empty licensing fields.
 */
import { logger } from "../logger.js";
import type { BatchResult, OpState } from "../types.js";
import { handleReprocessMetadata } from "./metadata-reprocess.js";

const CHECK_MS = 3 * 60 * 60 * 1000;
const LOOKBACK_MS = 45 * 24 * 60 * 60 * 1000;

export async function fillLateLicensing(
  step: (op: OpState) => Promise<BatchResult> = handleReprocessMetadata,
  now = Date.now(),
): Promise<{ checked: number; updated: number }> {
  const result = { checked: 0, updated: 0 };
  const params = { mode: "fill-missing-licensing", created_after: new Date(now - LOOKBACK_MS).toISOString() };
  let cursor: string | undefined;
  for (;;) {
    const page = await step({ status: "running", params, cursor });
    if (!page.ok) throw new Error(page.error ?? "licensing fill failed");
    result.checked += Number(page.checked ?? 0);
    result.updated += Number(page.updated ?? 0);
    if (page.done) break;
    if (typeof page.nextOffset !== "string" || page.nextOffset === cursor) throw new Error("licensing fill did not advance");
    cursor = page.nextOffset;
  }
  logger.info("late-licensing: looked up recent files again", result);
  return result;
}

/** A check called every loop tick that runs in the background, so other jobs never wait for it. */
export function backgroundCheck(name: string, everyMs: number, check: () => Promise<unknown>) {
  let lastCheckAt = 0;
  let inFlight = false;
  return (run = check, now = Date.now()): boolean => {
    if (inFlight || now - lastCheckAt < everyMs) return false;
    lastCheckAt = now;
    inFlight = true;
    void Promise.resolve().then(run)
      .catch((error) => logger.warn(`${name}: check failed`, { error: error instanceof Error ? error.message : String(error) }))
      .finally(() => { inFlight = false; });
    return true;
  };
}

export const maybeFillLateLicensing = backgroundCheck("late-licensing", CHECK_MS, () => fillLateLicensing());
