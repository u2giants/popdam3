// Same-day alert when new files wait for tagging and nothing is being tagged (#2091).
// It looks only at results in the database, so it also catches causes no other check
// knows about. Sent to the bulk-operation alert mailbox (docs/configuration.md).
import { TERMINAL_ERROR_CODES } from "./handlers/popsg-ai-tag.js";
import { db } from "./supabase.js";
import { logger } from "./logger.js";
import { alertTerminalFailure, type AlertDelivery, type TerminalRun } from "./terminal-outcomes.js";
import { orNull } from "./db-values.js";

export const STALL_AFTER_MS = 2 * 60 * 60 * 1000;
export const STALL_REPEAT_MS = 24 * 60 * 60 * 1000;

export interface TaggingProgress {
  /** When a file was last tagged; null when never. */
  lastTaggedAt: string | null;
  /** Arrival times of files still waiting. */
  waitingCreatedAt: string[];
}

/**
 * Files that arrived after the last tagged file and have waited two hours. Older
 * waiting files do not count: tagging has moved past them, so it is not stopped.
 */
export function stalledFiles(progress: TaggingProgress, now: number): { count: number; oldest: string } | null {
  const lastTagged = progress.lastTaggedAt ? new Date(progress.lastTaggedAt).getTime() : 0;
  const stalled = progress.waitingCreatedAt
    .map(at => new Date(at).getTime())
    .filter(at => at > lastTagged && now - at >= STALL_AFTER_MS)
    .sort((a, b) => a - b);
  return stalled.length ? { count: stalled.length, oldest: new Date(stalled[0]).toISOString() } : null;
}

export interface StallAlertDeps {
  progress(opKey: string): Promise<TaggingProgress>;
  lastError(opKey: string): string | undefined;
  send(run: TerminalRun): Promise<AlertDelivery>;
  now(): number;
}

const lastSent = new Map<string, number>();
export function resetStallAlertsForTests(): void { lastSent.clear(); }

const LIBRARIES = { "ai-tag-new": "PopDAM", "ai-tag-popsg": "PopSG" };

/** Returns the runs it alerted about. One alert per library per day while it lasts. */
export async function alertStalledTagging(deps: StallAlertDeps): Promise<string[]> {
  const alerted: string[] = [];
  const now = deps.now();
  for (const [opKey, library] of Object.entries(LIBRARIES)) {
    if (now - (lastSent.get(opKey) ?? -Infinity) < STALL_REPEAT_MS) continue;
    const progress = await deps.progress(opKey);
    const stalled = stalledFiles(progress, now);
    if (!stalled) continue;
    const lastError = deps.lastError(opKey);
    const at = new Date(now).toISOString();
    const delivery = await deps.send({
      operation: `${library} tagging of new files has stopped`,
      run_id: `stalled-${opKey}-${at}`,
      status: "failed",
      source_status: "failed",
      reason_code: "tagging_stalled",
      error: `New ${library} files waiting: at least ${stalled.count}. Last file tagged: ${progress.lastTaggedAt ?? "never"}.${lastError ? ` Last error: ${lastError}` : ""}`,
      progress: { waiting: stalled.count, oldest_waiting_since: stalled.oldest },
      started_at: stalled.oldest,
      ended_at: at,
    });
    logger.error("tagging of new files has stopped", { opKey, waiting: stalled.count, oldest: stalled.oldest, delivery });
    if (delivery !== "delivered") continue;
    lastSent.set(opKey, now);
    alerted.push(opKey);
  }
  return alerted;
}

type Rows = Array<Record<string, string>>;
function rows(result: { data: unknown; error: { message: string } | null }, what: string): Rows {
  if (result.error) throw new Error(`stalled-tagging check (${what}): ${result.error.message}`);
  return (result.data ?? []) as Rows;
}

export type PopdamWaiting = Array<{ id: string; primary_sort_tier: number }>;

/** One page of PopDAM files waiting for a tag, in priority order. */
export async function popdamWaitingPage(after?: PopdamWaiting[number]): Promise<PopdamWaiting> {
  return rows(await db().rpc("get_ai_tag_candidates", {
    p_mode: "untagged", p_limit: 200,
    p_after_tier: orNull(after?.primary_sort_tier ?? null), p_after_id: orNull(after?.id ?? null),
  }), "PopDAM waiting").map(f => ({ id: f.id, primary_sort_tier: Number(f.primary_sort_tier) }));
}

async function popdamProgress(firstPage: () => Promise<PopdamWaiting>): Promise<TaggingProgress> {
  const last = rows(await db().from("assets").select("ai_tagged_at").not("ai_tagged_at", "is", null)
    .order("ai_tagged_at", { ascending: false }).limit(1), "PopDAM last tag");
  const lastTaggedAt = last[0]?.ai_tagged_at ?? null;
  const now = Date.now();
  const progress: TaggingProgress = { lastTaggedAt, waitingCreatedAt: [] };
  if (lastTaggedAt && Date.parse(lastTaggedAt) >= now - STALL_AFTER_MS) return progress;

  // Priority order says nothing about arrival time. Stop at the first page
  // with stalled files (the alert reports a lower bound), or an empty page.
  let waiting = await firstPage();
  while (waiting.length) {
    const files = rows(await db().from("assets").select("created_at").in("id", waiting.map(f => f.id)), "PopDAM files");
    progress.waitingCreatedAt = files.map(f => f.created_at);
    if (stalledFiles(progress, now)) return progress;
    waiting = await popdamWaitingPage(waiting[waiting.length - 1]);
  }
  return progress;
}

/** Newest 200 PopSG arrivals of the last two weeks; tagged or refused files are finished. */
async function popsgProgress(): Promise<TaggingProgress> {
  const files = rows(await db().from("style_guide_files").select("id, created_at")
    .eq("is_active", true).not("thumbnail_url", "is", null)
    .gte("created_at", new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString())
    .order("created_at", { ascending: false }).limit(200), "PopSG files");
  const finished = files.length ? rows(await db().from("style_guide_tagging_state").select("style_guide_file_id, status, error_code")
    .eq("pipeline", "vision").in("status", ["completed", "failed"]).in("style_guide_file_id", files.map(f => f.id)), "PopSG finished") : [];
  const done = new Set(finished.filter(f => f.status === "completed" || TERMINAL_ERROR_CODES.has(f.error_code)).map(f => f.style_guide_file_id));
  const progress: TaggingProgress = { lastTaggedAt: null, waitingCreatedAt: files.filter(f => !done.has(f.id)).map(f => f.created_at) };
  // Finding the last tagged file reads every finished one (about 2 seconds, #2529):
  // ask only when a file has waited long enough for the answer to matter.
  if (!stalledFiles(progress, Date.now())) return progress;
  const last = rows(await db().from("style_guide_tagging_state").select("updated_at")
    .eq("pipeline", "vision").eq("status", "completed").order("updated_at", { ascending: false }).limit(1), "PopSG last tag");
  return { ...progress, lastTaggedAt: last[0]?.updated_at ?? null };
}

export function stallAlertDeps(lastError: StallAlertDeps["lastError"], popdamWaiting: () => Promise<PopdamWaiting>): StallAlertDeps {
  return {
    progress: opKey => opKey === "ai-tag-popsg" ? popsgProgress() : popdamProgress(popdamWaiting),
    lastError,
    send: run => alertTerminalFailure(run),
    now: () => Date.now(),
  };
}
