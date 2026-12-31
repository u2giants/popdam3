/**
 * Artwork often reaches PopDAM before its item reaches the ColdLion mirror, so the
 * file is saved without a licensor or property. Look recent ones up again
 * (popcre/designflow-frontend#836). The fill writes only empty licensing fields.
 */
import { logger } from "../logger.js";
import type { BatchResult, OpState } from "../types.js";
import { handleReprocessMetadata } from "./metadata-reprocess.js";
import { activeJobs } from "../operation-turns.js";
import { readConfig } from "./seadrive-mirror.js";

const CHECK_MS = 3 * 60 * 60 * 1000;
const FOLLOW_MS = 24 * 60 * 60 * 1000;
/** A comparison that had to stop goes on this soon. */
const FOLLOW_CHECK_MS = 15 * 60 * 1000;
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

/** Never beside another job, a file scan or the nightly work (midnight to 5 AM in New York). */
export function followMayRun(scan: { status?: string } | undefined, jobs: number, now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(now));
  return scan?.status !== "running" && jobs === 0 && hour >= 5;
}

export async function mayRunNow(): Promise<boolean> {
  const config = await readConfig<{ status?: string }>(["SCAN_PROGRESS"]);
  return followMayRun(config.SCAN_PROGRESS, activeJobs().size);
}

let followCursor: string | undefined;

/**
 * ColdLion corrects items after their files were read; bring every file in line once a
 * day (popcre/shared-db#8411). Returns whether all files were compared. It gives way before every page to
 * scans, jobs and the night, and keeps its place; after a restart it begins again, and only rows that differ are written.
 */
export async function followColdLion(step: Step = handleReprocessMetadata, mayRun: () => Promise<boolean> = mayRunNow): Promise<boolean> {
  const result = { checked: 0, updated: 0, done: false };
  while (!result.done && await mayRun()) {
    const answer = await step({ status: "running", params: { mode: "follow-coldlion" }, cursor: followCursor });
    if (!answer.ok) throw new Error(answer.error ?? "follow-coldlion failed");
    result.checked += Number(answer.checked ?? 0);
    result.updated += Number(answer.updated ?? 0);
    result.done = answer.done === true;
    if (!result.done && (typeof answer.nextOffset !== "string" || answer.nextOffset === followCursor)) throw new Error("follow-coldlion did not advance");
    followCursor = result.done ? undefined : answer.nextOffset as string;
  }
  if (result.checked > 0) logger.info("follow-coldlion: turn finished", result);
  return result.done;
}

let lastFollowAt = 0;

/** One full comparison a day; until it has reached the end, every check goes on with it. */
export async function followWhenDue(now = Date.now(), follow: () => Promise<boolean> = followColdLion) {
  if (now - lastFollowAt < FOLLOW_MS) return;
  if (await follow()) lastFollowAt = now;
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
export const maybeFollowColdLion = backgroundCheck("follow-coldlion", FOLLOW_CHECK_MS, () => followWhenDue());
