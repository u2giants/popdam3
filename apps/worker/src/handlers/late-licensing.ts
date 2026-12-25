/**
 * Artwork often reaches PopDAM before its item reaches the ColdLion mirror, so the
 * file is saved without a licensor or property. Look recent ones up again
 * (popcre/designflow-frontend#836). The fill writes only empty licensing fields.
 */
import { logger } from "../logger.js";
import type { BatchResult, OpState } from "../types.js";
import { handleReprocessMetadata } from "./metadata-reprocess.js";
import { readConfig } from "./seadrive-mirror.js";

const CHECK_MS = 3 * 60 * 60 * 1000;
const FOLLOW_MS = 24 * 60 * 60 * 1000;
const LOOKBACK_MS = 45 * 24 * 60 * 60 * 1000;

type Step = (op: OpState) => Promise<BatchResult>;

async function walk(name: string, params: Record<string, unknown>, step: Step): Promise<{ checked: number; updated: number }> {
  const result = { checked: 0, updated: 0 };
  let cursor: string | undefined;
  for (;;) {
    const page = await step({ status: "running", params, cursor });
    if (!page.ok) throw new Error(page.error ?? `${name} failed`);
    result.checked += Number(page.checked ?? 0);
    result.updated += Number(page.updated ?? 0);
    if (page.done) break;
    if (typeof page.nextOffset !== "string" || page.nextOffset === cursor) throw new Error(`${name} did not advance`);
    cursor = page.nextOffset;
  }
  logger.info(`${name}: finished`, result);
  return result;
}

export function fillLateLicensing(step: Step = handleReprocessMetadata, now = Date.now()) {
  return walk("late-licensing", { mode: "fill-missing-licensing", created_after: new Date(now - LOOKBACK_MS).toISOString() }, step);
}

/** Off unless this setting is true: the first run corrects tens of thousands of files (popcre/shared-db#8411). */
export const FOLLOW_SETTING = "FILES_FOLLOW_COLDLION";
const switchedOn = async () => (await readConfig<unknown>([FOLLOW_SETTING]))[FOLLOW_SETTING] === true;

/** ColdLion corrects items after their files were read; bring every file in line once a day. */
export async function followColdLion(step: Step = handleReprocessMetadata, isOn: () => Promise<boolean> = switchedOn) {
  if (!(await isOn())) return null;
  return walk("follow-coldlion", { mode: "follow-coldlion" }, step);
}

let lastCheckAt = 0;
let lastFollowAt = 0;

/** The late fill every three hours, followed once a day by the comparison of all files. */
export async function keepFilesInLine(now = Date.now(), fill: () => Promise<unknown> = fillLateLicensing, follow: () => Promise<unknown> = followColdLion) {
  await fill();
  if (now - lastFollowAt < FOLLOW_MS) return;
  if ((await follow()) !== null) lastFollowAt = now;
}
let inFlight = false;

/** Called every loop tick; runs in the background so other jobs never wait for it. */
export function maybeFillLateLicensing(run: () => Promise<unknown> = () => keepFilesInLine(), now = Date.now()): boolean {
  if (inFlight || now - lastCheckAt < CHECK_MS) return false;
  lastCheckAt = now;
  inFlight = true;
  void Promise.resolve().then(run)
    .catch((error) => logger.warn("late-licensing: check failed", { error: error instanceof Error ? error.message : String(error) }))
    .finally(() => { inFlight = false; });
  return true;
}
