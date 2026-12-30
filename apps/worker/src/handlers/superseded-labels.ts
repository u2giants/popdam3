/**
 * Keeps the "Superseded" labels in line with the catalog (#2748): once a day it reads every
 * design file, applies superseded-rule.ts and saves only what changed. A new, renamed or
 * re-saved file can change the label of others, so it always compares the whole catalog.
 * Corrections by a person live beside the computed values and are never touched here.
 */
import { asJson, orNull } from "../db-values.js";
import { rowOrThrow } from "../db-result.js";
import { logger } from "../logger.js";
import { type DesignFile, DESIGN_FILE_TYPES, findSuperseded, type Superseded } from "../superseded-rule.js";
import { db } from "../supabase.js";
import { backgroundCheck, mayRunNow } from "./late-licensing.js";

const CHECK_MS = 15 * 60 * 1000;
const REFRESH_MS = 24 * 60 * 60 * 1000;
/** The most rows the database returns at once. */
const PAGE = 1000;
/** The most changes the database accepts at once. */
const CHANGES = 500;
/** Above this many stored labels, a run may not clear more than half of them. */
const SAFETY_ROWS = 1000;

export interface StoredLabel {
  asset_id: string;
  reason: string;
  newer_asset_id: string | null;
}

interface Change {
  asset_id: string;
  /** Null: the file loses its label. */
  label: Superseded | null;
}

export interface LabelStore {
  /** The next files after this id; none at the end. Throws when the read failed. */
  files(after: string | null): Promise<DesignFile[]>;
  stored(after: string | null): Promise<StoredLabel[]>;
  apply(set: StoredLabel[], clear: string[]): Promise<{ set_count: number; cleared_count: number }>;
}

const liveStore: LabelStore = {
  async files(after) {
    const query = db().from("assets").select("id, file_type, filename, relative_path, file_size, modified_at")
      .eq("is_deleted", false).is("file_missing_at", null).in("file_type", DESIGN_FILE_TYPES);
    return rowOrThrow(await (after ? query.gt("id", after) : query).order("id").limit(PAGE), "the design files") ?? [];
  },
  async stored(after) {
    return rowOrThrow(await db().rpc("list_computed_superseded", { p_after: orNull(after), p_limit: PAGE }), "the Superseded labels") ?? [];
  },
  async apply(set, clear) {
    const rows = rowOrThrow(await db().rpc("apply_superseded_changes", { p_set: asJson(set), p_clear: clear }), "the result of saving Superseded labels");
    if (!rows?.[0]) throw new Error("Saving Superseded labels gave no result");
    return rows[0];
  },
};

/**
 * Every row, or null when the check must give way. It reads until a page is empty, because
 * a short page may also mean that the database returns fewer rows than asked for.
 */
async function readAll<T>(read: (after: string | null) => Promise<T[]>, idOf: (row: T) => string, mayRun: () => Promise<boolean>): Promise<T[] | null> {
  const rows: T[] = [];
  let after: string | null = null;
  for (;;) {
    if (!await mayRun()) return null;
    const page = await read(after);
    if (!page.length) return rows;
    rows.push(...page);
    const last = idOf(page[page.length - 1]);
    if (last === after) throw new Error("Reading for the Superseded labels did not advance");
    after = last;
  }
}

/** One full comparison. Returns whether it was finished; a failed read throws before anything is written. */
export async function refreshSupersededLabels(store: LabelStore = liveStore, mayRun: () => Promise<boolean> = mayRunNow): Promise<boolean> {
  const started = Date.now();
  const files = await readAll(store.files, (file) => file.id, mayRun);
  const stored = files && await readAll(store.stored, (row) => row.asset_id, mayRun);
  if (!files || !stored) return false;

  const found = findSuperseded(files);
  const before = new Map(stored.map((row) => [row.asset_id, row]));
  const cleared = stored.filter((row) => !found.has(row.asset_id));
  if (stored.length > SAFETY_ROWS && cleared.length > stored.length / 2) {
    logger.error("superseded-labels: nothing written, because most labels would disappear", {
      files: files.length, stored: stored.length, found: found.size, wouldClear: cleared.length,
    });
    // Compared to the end. Looking again within the day would only repeat the error.
    return true;
  }

  const changes: Change[] = cleared.map((row) => ({ asset_id: row.asset_id, label: null }));
  for (const [asset_id, label] of found) {
    const row = before.get(asset_id);
    if (row?.reason !== label.reason || row.newer_asset_id !== label.newerAssetId) changes.push({ asset_id, label });
  }
  const result = { set: 0, cleared: 0 };
  for (let i = 0; i < changes.length; i += CHANGES) {
    const part = changes.slice(i, i + CHANGES);
    const answer = await store.apply(
      part.flatMap(({ asset_id, label }) => label ? [{ asset_id, reason: label.reason, newer_asset_id: label.newerAssetId }] : []),
      part.flatMap(({ asset_id, label }) => label ? [] : [asset_id]),
    );
    result.set += answer.set_count;
    result.cleared += answer.cleared_count;
  }

  const byName = [...found.values()].filter((label) => label.reason === "name").length;
  logger.info("superseded-labels: finished", {
    files: files.length, byName, byFolder: found.size - byName, ...result, seconds: Math.round((Date.now() - started) / 1000),
  });
  return true;
}

let lastRefreshAt = 0;

/** One full comparison a day. One that gave way or failed begins again at the next check. */
export async function refreshWhenDue(now = Date.now(), refresh: () => Promise<boolean> = refreshSupersededLabels) {
  if (now - lastRefreshAt < REFRESH_MS) return;
  if (await refresh()) lastRefreshAt = now;
}

export const maybeRefreshSupersededLabels = backgroundCheck("superseded-labels", CHECK_MS, () => refreshWhenDue());
