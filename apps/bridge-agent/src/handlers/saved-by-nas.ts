/**
 * "Saved by" from the office NAS's own logs (u2giants/popdam3#1342).
 *
 * The NAS monitoring API (synology-monitor nas-api, read-only POST
 * /file-activity) returns events with the person's name from the SMB transfer
 * log, the File Station transfer log and the Synology Drive log.
 *
 * Two kinds of answer:
 * - "save": an event on the same file at its saved time (SMB/File Station:
 *   within 5 minutes and the same size; Drive: up to 15 minutes later).
 * - "transfer": the file was copied, downloaded or uploaded in and kept its
 *   original saved time, so the log shows the person later. Only accepted when
 *   the log between the saved time and the first snapshot holding this
 *   version shows exactly one person bringing the file in once, and nothing
 *   else (no delete, no second create), with every log read succeeding.
 *   A save is still named when part of the log read failed: a found event is valid.
 *
 * Optional: without admin_config NAS_FILE_ACTIVITY (or the
 * NAS_FILE_ACTIVITY_URL/TOKEN env vars) nothing changes.
 */
import type { SnapshotVersion } from "./snapshot-tools.js";

export interface NasEvent {
  source: "smb" | "drive" | "filestation";
  time: number;
  username: string;
  /** Verb for SMB/File Station; a Drive log code, which may arrive as a number. */
  action: string | number;
  size?: number;
  path: string;
}
export interface SavedByNas {
  name: string;
  via: "smb" | "drive" | "filestation";
  /** "transfer" = brought in later with its original saved time (copy, download, upload). */
  kind?: "save" | "transfer";
}

/** Seconds either side of the saved time. App saves write a temp file, then rename it in. */
export const WINDOW_SEC = 300;
/** Drive can log a save a few minutes after the file's saved time. */
export const DRIVE_LATE_SEC = 900;
/** The NAS API reads at most 6 hours per call. */
export const CHUNK_SEC = 6 * 3600;
/** Longest gap between snapshots we search for a transfer (covers a weekend). */
export const MAX_TRANSFER_SEC = 72 * 3600;
const TIMEOUT_MS = 15_000;
/** All log reads for one listing share this deadline. */
const LISTING_DEADLINE_MS = 20_000;

/** `IML\asilva` → `asilva`. */
export function displayUser(u: string): string {
  const i = u.lastIndexOf("\\");
  return i >= 0 ? u.slice(i + 1) : u;
}

/** Path on the share ends with the version's relative path (SMB paths start with the share name). */
export function samePath(eventPath: string, rel: string): boolean {
  const e = eventPath.toLowerCase();
  const r = "/" + rel.toLowerCase().replace(/^\/+/, "");
  return e === r || e.endsWith(r);
}

const SAVE_ACTIONS = new Set(["write", "rename", "create", "upload", "move", "copy"]);
/**
 * Synology Drive log codes that put a file version in place (u2giants/popdam3#1357),
 * from Drive's own log viewer (SYNO.SDS.CSTN.LogType) and checked live on 2026-12-02
 * (#1653): 4 restore an older version in place, 13 add, 15 modify, 17 rename,
 * 18 copy, 19 restore an older version as a copy. Others such as 14 remove,
 * 23 download, 24 preview, 68/69 lock/unlock are not saves. 56 (file request
 * upload) is not a save either: Drive logs the request's owner, not the
 * outside person who uploaded the file.
 */
export const DRIVE_SAVE_CODES = new Set(["4", "13", "15", "17", "18", "19"]);
/** Drive codes known not to be saves; anything else is logged once so a format change is visible. */
const DRIVE_OTHER_CODES = new Set(["14", "23", "24", "56", "68", "69"]);
const warnedDriveActions = new Set<string>();
const MAX_DRIVE_WARNINGS = 10;

/** Is this Drive action a save? Accepts the code as a string or a number. */
export function isDriveSave(action: unknown): boolean {
  const code = action === undefined || action === null ? "" : String(action).trim();
  if (DRIVE_SAVE_CODES.has(code)) return true;
  if (!DRIVE_OTHER_CODES.has(code) && warnedDriveActions.size < MAX_DRIVE_WARNINGS && !warnedDriveActions.has(code)) {
    warnedDriveActions.add(code);
    console.warn(`[saved-by-nas] unrecognised Drive action ${JSON.stringify(action)}; not treated as a save`);
  }
  return false;
}

export function pickSaver(v: Pick<SnapshotVersion, "source_path" | "size" | "mtime">, events: NasEvent[]): SavedByNas | null {
  const t = Math.floor(new Date(v.mtime).getTime() / 1000);
  let best: NasEvent | null = null;
  for (const e of events) {
    if (!e.username?.trim() || !samePath(e.path, v.source_path)) continue;
    const d = e.time - t;
    if (e.source === "drive") {
      if (d < -WINDOW_SEC || d > DRIVE_LATE_SEC || !isDriveSave(e.action)) continue;
      // Drive logs no size, so a Drive save names the saver only when no other
      // person saved the same file through Drive in the window.
      const other = events.some((o) => o.source === "drive" && isDriveSave(o.action) && samePath(o.path, v.source_path)
        && o.time - t >= -WINDOW_SEC && o.time - t <= DRIVE_LATE_SEC
        && !!o.username?.trim() && o.username.toLowerCase() !== e.username.toLowerCase());
      if (other) continue;
    } else {
      if (Math.abs(d) > WINDOW_SEC || !SAVE_ACTIONS.has(String(e.action))) continue;
      // SMB/File Station record the size; a rename's size is the finished file's size.
      if (e.size && e.size !== v.size) continue;
      // Without a size, only trust the event when nobody else touched the file in the window.
      if (!e.size) {
        const users = new Set(events
          .filter((o) => o.source !== "drive" && o.username?.trim() && samePath(o.path, v.source_path) && Math.abs(o.time - t) <= WINDOW_SEC)
          .map((o) => o.username.toLowerCase()));
        if (users.size !== 1) continue;
      }
    }
    if (!best || Math.abs(e.time - t) < Math.abs(best.time - t)) best = e;
  }
  return best ? { name: displayUser(best.username), via: best.source, kind: "save" } : null;
}

/** Bounds for a transfer: after the saved time and the last snapshot without this version, up to the first snapshot with it. */
export function transferBounds(v: Pick<SnapshotVersion, "mtime" | "first_taken_at" | "prev_taken_at">): { since: number; until: number } | null {
  const t = Math.floor(new Date(v.mtime).getTime() / 1000);
  const until = Math.floor(new Date(v.first_taken_at).getTime() / 1000);
  const prev = v.prev_taken_at ? Math.floor(new Date(v.prev_taken_at).getTime() / 1000) : until - MAX_TRANSFER_SEC;
  const since = Math.max(t - WINDOW_SEC, prev);
  if (!(until > since) || until - since > MAX_TRANSFER_SEC) return null;
  return { since, until };
}

/** Arrival actions by the same person this close together count as one copy. */
export const ARRIVAL_MERGE_SEC = 120;
const ARRIVALS = new Set(["create", "upload", "copy", "move"]);

/**
 * One unambiguous transfer in the bounds, or null. Exactly one person; exactly one
 * arrival (create/upload/copy/move; several within 2 minutes count as one); no delete.
 * Evidence is an event with the final size, or a create followed by a write from
 * that person (large copies log a chunk size). A lone write or rename is not a transfer.
 */
export function pickTransfer(
  v: Pick<SnapshotVersion, "source_path" | "size">,
  events: NasEvent[],
  b: { since: number; until: number },
): SavedByNas | null {
  const on = events
    .filter((e) => e.source !== "drive" && e.username?.trim() && samePath(e.path, v.source_path) && e.time >= b.since && e.time <= b.until)
    .sort((a, c) => a.time - c.time);
  if (on.length === 0) return null;
  if (new Set(on.map((e) => e.username.toLowerCase())).size !== 1) return null;
  if (on.some((e) => e.action === "delete")) return null;
  const arrivals = on.filter((e) => ARRIVALS.has(String(e.action)));
  if (arrivals.length === 0) return null;
  if (arrivals[arrivals.length - 1].time - arrivals[0].time > ARRIVAL_MERGE_SEC) return null;
  const finalSize = on.find((e) => SAVE_ACTIONS.has(String(e.action)) && e.size === v.size);
  const create = on.find((e) => e.action === "create");
  const writeAfter = create && on.find((e) => e.action === "write" && e.time >= create.time);
  const ev = finalSize ?? (writeAfter ? create : undefined);
  return ev ? { name: displayUser(ev.username), via: ev.source, kind: "transfer" } : null;
}

/** Set from the server's heartbeat config (admin_config NAS_FILE_ACTIVITY); env vars are a fallback. */
let fromServer: { url?: string; token?: string } | null = null;
export function setNasFileActivity(cfg: { url?: string; token?: string } | null): void {
  const url = typeof cfg?.url === "string" ? cfg.url.trim() : "";
  const token = typeof cfg?.token === "string" ? cfg.token.trim() : "";
  fromServer = url && token ? { url, token } : null;
}
function currentEnv(): { url?: string; token?: string } {
  return fromServer ?? { url: process.env.NAS_FILE_ACTIVITY_URL?.trim(), token: process.env.NAS_FILE_ACTIVITY_TOKEN?.trim() };
}

/** Why a log read gave no answer; counted per listing and logged once. */
export type ReadFailure = "status" | "timeout" | "parse" | "errors" | "deadline" | "network";

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Events for [since, until] in 6-hour reads; null if any read fails.
 * strict: an `errors` entry for SMB, the SMB archive or File Station also means null (incomplete coverage).
 */
async function readEvents(
  env: { url: string; token: string },
  fetchFn: Fetch,
  since: number,
  until: number,
  contains: string,
  deadline: number,
  strict: boolean,
  fail: (why: ReadFailure) => void,
): Promise<NasEvent[] | null> {
  const out: NasEvent[] = [];
  for (let s = since; s <= until; s += CHUNK_SEC + 1) {
    const left = deadline - Date.now();
    if (left <= 0) { fail("deadline"); return null; }
    let res: Response;
    try {
      res = await fetchFn(`${env.url.replace(/\/+$/, "")}/file-activity`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ since: s, until: Math.min(until, s + CHUNK_SEC), contains }),
      signal: AbortSignal.timeout(Math.min(TIMEOUT_MS, left)),
      });
    } catch (e) {
      fail((e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError" ? "timeout" : "network");
      return null;
    }
    if (!res.ok) { fail("status"); return null; }
    let body: { events?: NasEvent[]; errors?: Record<string, string> };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      fail("parse");
      return null;
    }
    if (body.errors && Object.keys(body.errors).length > 0) fail("errors");
    // A failed SMB or File Station read means the log was not fully seen.
    if (strict && (body.errors?.smb || body.errors?.["smb-archive"] || body.errors?.filestation)) return null;
    out.push(...(body.events ?? []));
  }
  return out;
}

export async function addNasSavers<T extends SnapshotVersion>(
  versions: T[],
  env: { url?: string; token?: string } = currentEnv(),
  fetchFn: Fetch = fetch,
  deadlineMs = LISTING_DEADLINE_MS,
  warn: (msg: string, meta: Record<string, unknown>) => void = (m, meta) => console.warn(`[saved-by-nas] ${m}`, JSON.stringify(meta)),
): Promise<Array<T & { saved_by_nas?: SavedByNas }>> {
  if (!env.url || !env.token) return versions;
  const cfg = { url: env.url, token: env.token };
  const deadline = Date.now() + deadlineMs;
  const out: Array<T & { saved_by_nas?: SavedByNas }> = [...versions];
  const failures: Partial<Record<ReadFailure, number>> = {};
  const fail = (why: ReadFailure) => { failures[why] = (failures[why] ?? 0) + 1; };
  // Versions that differ only by folder ask the same question; read it once.
  const memo = new Map<string, Promise<NasEvent[] | null>>();
  const read = (since: number, until: number, contains: string, strict: boolean) => {
    const key = `${since}|${until}|${contains}|${strict}`;
    let p = memo.get(key);
    if (!p) { p = readEvents(cfg, fetchFn, since, until, contains, deadline, strict, fail); memo.set(key, p); }
    return p;
  };
  // Newest first, so the versions at the top of the list get the shared time budget.
  const order = versions.map((_, i) => i).sort((a, b) => versions[b].first_taken_at.localeCompare(versions[a].first_taken_at));
  for (const i of order) {
    const v = versions[i];
    const t = Math.floor(new Date(v.mtime).getTime() / 1000);
    const contains = v.source_path.split("/").pop() ?? "";
    try {
      const near = await read(t - WINDOW_SEC, t + DRIVE_LATE_SEC, contains, false);
      let who = near ? pickSaver(v, near) : null;
      if (!who) {
        const b = transferBounds(v);
        const events = b ? await read(b.since, b.until, contains, true) : null;
        if (b && events) who = pickTransfer(v, events, b);
      }
      if (who) out[i] = { ...v, saved_by_nas: who };
    } catch {
      // names are a bonus; never fail the listing
      fail("parse");
    }
  }
  if (Object.keys(failures).length > 0) warn("NAS saved-by lookups incomplete", { versions: versions.length, failures });
  return out;
}
