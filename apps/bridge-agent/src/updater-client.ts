/**
 * Asks the updater container for an update check or an update (#2039). This program opens
 * design files, so it does not control Docker itself. The other side, and the reason for the
 * two one-way folders, is apps/bridge-updater/src/updater.ts.
 */
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** The updater looks for a request every second. */
const ANSWER_MS = 30_000;
/** Longer than the updater's own limits for the pull and for Compose together. */
const FINISH_MS = 12 * 60_000;
const POLL_MS = 500;

interface UpdaterStatus {
  id: string | null;
  state: "working" | "done" | "failed";
  updated_at: string;
  error?: string;
  current_digest?: string;
  latest_digest?: string;
}

let busy = false;

/**
 * Resolves when the updater is done and throws with its reason when it failed. After a
 * successful "apply" it normally does neither: this container has been replaced by then.
 */
export async function askUpdater(dir: string, action: "check" | "apply"): Promise<UpdaterStatus> {
  if (!dir) throw new Error("This installation has no updater container. Install the current docker-compose.yml (docs/deployment.md, Bridge Agent Deployment).");
  if (busy) throw new Error("Another update request is still running");
  busy = true;
  const requestFile = join(dir, "request", "request.json");
  try {
    const id = randomUUID();
    const asked = Date.now();
    await writeFile(`${requestFile}.new`, JSON.stringify({ id, action, requested_at: new Date(asked).toISOString() }));
    await rename(`${requestFile}.new`, requestFile);
    for (let answered = false; ; await sleep(POLL_MS)) {
      const status = await readStatus(join(dir, "status", "status.json"));
      const refused = status?.id === null && Date.parse(status.updated_at) >= asked;
      if (status && (status.id === id || refused)) {
        if (status.state === "failed") throw new Error(status.error || "The updater failed without a reason");
        if (status.state === "done") return status;
        answered = true;
      }
      if (!answered && Date.now() - asked > ANSWER_MS) {
        throw new Error("The updater is not answering. Check that the popdam-bridge-updater container is running.");
      }
      if (Date.now() - asked > FINISH_MS) throw new Error("The updater did not finish in time");
    }
  } finally {
    // Withdrawn, so an updater that starts late does not act on it. It also ignores old requests by itself.
    await rm(requestFile, { force: true }).catch(() => {});
    busy = false;
  }
}

/** Null when there is no status yet. The updater replaces the file whole, so it is never half-written. */
async function readStatus(path: string): Promise<UpdaterStatus | null> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`The updater's status could not be read: ${(e as Error).message}`);
  }
}
