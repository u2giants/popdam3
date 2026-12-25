/**
 * End-of-scan reconciliation of the catalog against the disk (#1117).
 *
 * A file deleted from the NAS used to stay live forever: nothing compared the
 * catalog with the disk. After a complete scan the bridge pages through every
 * live record under the scanned roots; any record the walk did not see is
 * checked on disk, and only a real ENOENT counts as missing.
 *
 * A missing record is hidden only when the same file is proven to exist at
 * another live path (#1198, owner ruling 2026-11-19: artwork deleted from the
 * NAS must not disappear from PopDAM). The cloud holds that proof — a live
 * record with the same identity whose pair passes the stale-retirement check —
 * and reports every record it left in place as `kept`. The bridge sends every
 * confirmed-absent record; hiding or keeping is the cloud's decision.
 *
 * Guards, all of which must hold before anything is retired:
 *  - every scan root lists at least one entry, before and after the checks
 *    (an unmounted share shows an empty folder);
 *  - a record under a folder the walk could not read is left alone, and if
 *    the list of such folders was cut short nothing is retired at all;
 *  - the missing share stays under a ceiling, so a half-mounted volume cannot
 *    empty the catalog.
 * Retirement is a soft delete; a file that returns revives its record.
 *
 * A record already marked "no longer on the NAS" was sent before and had no
 * surviving copy. It is sent again only when the caller asks for the daily
 * recheck (#2200); newly missing records are sent on every scan.
 */
import { resolveUnderRoot } from "./common/path-containment.js";

export interface LiveAssetPath {
  id: string;
  relative_path: string;
  /** "No longer on the NAS" mark set by a previous reconcile (#1198); cleared when the walk sees the file again. */
  file_missing_at?: string | null;
}

export interface ReconcileDeps {
  listLivePaths: (afterId: string | null) => Promise<{ assets: LiveAssetPath[]; next_after_id: string | null }>;
  retire: (
    assets: Array<{ asset_id: string; confirmed_absent_path: string }>,
    clearMissingFlags?: string[],
    scanMissingIds?: string[],
  ) => Promise<{ retired: number; kept?: number; flagged?: number; cleared?: number; error?: string }>;
  stat: (path: string) => Promise<unknown>;
  readdir: (path: string) => Promise<string[]>;
  shouldAbort?: () => boolean;
}

export interface ReconcileOptions {
  mountRoot: string;
  scanRoots: string[];
  seenPaths: ReadonlySet<string>;
  /** Folders the walk could not read, relative to the mount root. */
  skippedDirs: string[];
  /** True when the skipped-folder list hit its cap and may be incomplete. */
  skippedDirsTruncated: boolean;
  /** Refuse when more than this share of the live records under the roots is missing. */
  maxMissingFraction?: number;
  /** ...unless the missing count is at most this (small libraries, small cleanups). */
  minMissingAllowance?: number;
  retireBatchSize?: number;
  statConcurrency?: number;
  /** Also send records already marked missing, in case a copy has turned up since (#2200). */
  recheckMarked?: boolean;
}

export interface ReconcileResult {
  live_under_roots: number;
  missing: number;
  retired: number;
  /** Confirmed-absent records the cloud left in place: no surviving copy proved a move (#1198). */
  kept: number;
  flagged: number;
  /** "No longer on the NAS" marks cleared because the walk saw the file again. */
  cleared_missing_flags: number;
  /** Missing records already marked by an earlier scan: left for the daily recheck, or sent in it (#2200). */
  marked_skipped: number;
  marked_rechecked: number;
  refused?: "skipped_dirs" | "root_unreadable" | "too_many_missing" | "aborted" | "retire_failed";
  /** With refused="retire_failed": why the cloud stopped accepting retirements. */
  retire_error?: string;
}

const fold = (p: string) => p.normalize("NFC").toLowerCase();

async function rootsReadable(roots: string[], readdir: ReconcileDeps["readdir"]): Promise<boolean> {
  if (roots.length === 0) return false;
  for (const root of roots) {
    try {
      if ((await readdir(root)).length === 0) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export async function reconcileMissingFiles(options: ReconcileOptions, deps: ReconcileDeps): Promise<ReconcileResult> {
  const result: ReconcileResult = { live_under_roots: 0, missing: 0, retired: 0, kept: 0, flagged: 0, cleared_missing_flags: 0, marked_skipped: 0, marked_rechecked: 0 };
  if (options.skippedDirsTruncated) return { ...result, refused: "skipped_dirs" };
  const skipped = options.skippedDirs.map((d) => d.replace(/^\/+|\/+$/g, "")).filter(Boolean);

  const roots = options.scanRoots.map((r) => r.replace(/\/+$/, ""));
  if (!await rootsReadable(roots, deps.readdir)) return { ...result, refused: "root_unreadable" };

  // Guards against a name that differs from the catalog only by letter case or
  // Unicode form: such a file is present, whatever stat says about the old spelling.
  const seenFolded = new Set<string>();
  for (const p of options.seenPaths) seenFolded.add(fold(p));

  const concurrency = options.statConcurrency ?? 8;
  const newlyMissing: Array<{ asset_id: string; confirmed_absent_path: string }> = [];
  const markedMissing: Array<{ asset_id: string; confirmed_absent_path: string }> = [];
  // Records marked "no longer on the NAS" whose file the walk saw again —
  // the mark is cleared on this pass (#1198). An unchanged return never
  // reaches ingest, so this is the only place that can clear it.
  const clearFlags: string[] = [];
  let afterId: string | null = null;
  do {
    if (deps.shouldAbort?.()) return { ...result, refused: "aborted" };
    const page = await deps.listLivePaths(afterId);
    const toCheck: Array<LiveAssetPath & { fullPath: string }> = [];
    for (const asset of page.assets) {
      if (!asset.relative_path) continue;
      let fullPath: string;
      try {
        fullPath = resolveUnderRoot(options.mountRoot, asset.relative_path);
      } catch {
        continue;
      }
      if (!roots.some((root) => fullPath.startsWith(`${root}/`))) continue;
      result.live_under_roots++;
      if (options.seenPaths.has(asset.relative_path) || seenFolded.has(fold(asset.relative_path))) {
        if (asset.file_missing_at) clearFlags.push(asset.id);
        continue;
      }
      if (skipped.some((d) => asset.relative_path === d || asset.relative_path.startsWith(`${d}/`))) continue;
      toCheck.push({ ...asset, fullPath });
    }
    for (let i = 0; i < toCheck.length; i += concurrency) {
      await Promise.all(toCheck.slice(i, i + concurrency).map(async (asset) => {
        try {
          await deps.stat(asset.fullPath);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") {
            (asset.file_missing_at ? markedMissing : newlyMissing).push({ asset_id: asset.id, confirmed_absent_path: asset.relative_path });
          }
        }
      }));
    }
    afterId = page.next_after_id;
  } while (afterId);

  // Clears are safe (the walk saw the file) and run even when the missing pass
  // refuses; a failure stops the run like a failed retirement batch.
  for (let i = 0; i < clearFlags.length; i += 100) {
    if (deps.shouldAbort?.()) return { ...result, refused: "aborted" };
    try {
      const { cleared, error } = await deps.retire([], clearFlags.slice(i, i + 100));
      result.cleared_missing_flags += cleared ?? 0;
      if (error) return { ...result, refused: "retire_failed", retire_error: error };
    } catch (e) {
      return { ...result, refused: "retire_failed", retire_error: (e as Error).message };
    }
  }

  // The ceiling below counts marked and new records together.
  result.missing = newlyMissing.length + markedMissing.length;
  if (result.missing === 0) return result;

  const ceiling = Math.max(
    options.minMissingAllowance ?? 200,
    Math.floor(result.live_under_roots * (options.maxMissingFraction ?? 0.2)),
  );
  if (result.missing > ceiling) return { ...result, refused: "too_many_missing" };
  if (!await rootsReadable(roots, deps.readdir)) return { ...result, refused: "root_unreadable" };

  // New losses go first, so a failure while rechecking old ones cannot hold them back.
  const toSend = options.recheckMarked ? [...newlyMissing, ...markedMissing] : newlyMissing;
  if (!options.recheckMarked) result.marked_skipped = markedMissing.length;

  // A failed batch (the soft delete fires heavy search-index triggers and can
  // hit the statement timeout) stops the run but keeps the count of what was
  // already retired; the next scan picks up the rest.
  const batchSize = options.retireBatchSize ?? 25;
  // A later batch must never supply proof of a move for an earlier one. Marked
  // records need no naming: the cloud never accepts a marked record as proof.
  const scanMissingIds = toSend.length > batchSize ? newlyMissing.map((item) => item.asset_id) : [];
  for (let i = 0; i < toSend.length; i += batchSize) {
    if (deps.shouldAbort?.()) return { ...result, refused: "aborted" };
    try {
      const { retired, kept, flagged, error } = await deps.retire(toSend.slice(i, i + batchSize), [], scanMissingIds);
      result.marked_rechecked += Math.max(0, Math.min(i + batchSize, toSend.length) - Math.max(i, newlyMissing.length));
      result.retired += retired;
      result.kept += kept ?? 0;
      result.flagged += flagged ?? 0;
      if (error) return { ...result, refused: "retire_failed", retire_error: error };
    } catch (e) {
      return { ...result, refused: "retire_failed", retire_error: (e as Error).message };
    }
  }
  return result;
}
