import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const STATE_SUFFIX = ".missing-recheck.json";

/** Today's calendar date in New York, as YYYY-MM-DD. */
export function newYorkDate(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** State file for one tenant: the config file's name with `.missing-recheck.json` in its place. */
export function recheckStatePath(agentConfigPath: string): string {
  const base = agentConfigPath.endsWith(".json") ? agentConfigPath.slice(0, -".json".length) : agentConfigPath;
  return base + STATE_SUFFIX;
}

/**
 * Runs the missing-file pass. The first run of each New York day is told to
 * recheck records already marked missing; the day is saved only after a run
 * that is not refused. A failed save warns and does not fail the run.
 */
export async function runWithDailyRecheck<T extends { refused?: string }>(
  statePath: string,
  run: (recheckMarked: boolean) => Promise<T>,
  deps?: { now?: () => Date; warn?: (message: string, detail: Record<string, unknown>) => void },
): Promise<T> {
  const now = deps?.now ?? (() => new Date());
  const warn = deps?.warn ?? (() => {});
  const today = newYorkDate(now());

  let lastFullCheck: unknown;
  try {
    const parsed: unknown = JSON.parse(await readFile(statePath, "utf-8"));
    if (parsed && typeof parsed === "object") lastFullCheck = (parsed as Record<string, unknown>).last_full_check;
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== "ENOENT") {
      warn("Missing-recheck state unreadable; rechecking marked records", { statePath, error: (e as Error).message });
    }
  }

  const recheckMarked = lastFullCheck !== today;
  const result = await run(recheckMarked);

  if (recheckMarked && result.refused === undefined) {
    try {
      await mkdir(dirname(statePath), { recursive: true });
      await writeFile(statePath, JSON.stringify({ last_full_check: today }), "utf-8");
    } catch (e) {
      warn("Could not save missing-recheck state; next scan will recheck marked records", {
        statePath,
        error: (e as Error).message,
      });
    }
  }
  return result;
}
