/**
 * Filesystem scanner per WORKER_LOGIC §4.
 *
 * - Validates roots at startup (fail-fast)
 * - Does NOT follow symlinks
 * - Tracks counters for all error conditions
 * - Yields file candidates (.psd, .ai) with stat info
 *
 * Last reviewed: 2026-02-24
 */

import { readdir, stat } from "node:fs/promises";
import { join, dirname, extname, basename, relative } from "node:path";
import type { Dirent } from "node:fs";
import { config } from "./config.js";
import { inodeKey, volumeKeyOf } from "./nas-file-identity.js";
import { logger } from "./common/logger.js";
import type { Counters } from "./api-client.js";
import { isJunkFile, shouldSkipFolder, shouldSkipPath, resetSkipWarnings } from "@popdam/path-filters";

import {
  isFilenameExcludedByRules, isFolderExcludedByRules, matchesImageRules, matchesPdfRules,
  normalizeIngestionRules, RASTER_EXTENSIONS as RASTER_LIST, SUPPORTED_EXTENSIONS as SUPPORTED_LIST, takesAnyPdfInFolder,
  type IngestionRule,
} from "./common/ingestion-rules.js";

const SUPPORTED_EXTENSIONS = new Set<string>(SUPPORTED_LIST);
const RASTER_EXTENSIONS = new Set<string>(RASTER_LIST);

// Admin-managed extras from Settings → Storage → Ingestion Rules. A damaged
// setting normalizes to none, leaving the built-in rules in force.
let activeRules: IngestionRule[] = [];

export function setIngestionRules(raw: unknown): void {
  activeRules = normalizeIngestionRules(raw);
}

// Accept comp-view, compview, mockup, whole-word COMP variants,
// and configured image_include matches for PNG and JPEG files.
export function isCompViewFilename(filename: string): boolean {
  return matchesImageRules(filename, activeRules);
}

export function isPdfCandidate(filename: string): boolean {
  return !isFilenameExcludedByRules(filename, activeRules) && matchesPdfRules(filename, activeRules);
}

function isEligiblePdfSibling(entry: Dirent, dir: string): boolean {
  // The style-folder exception requires a folder without an Illustrator or
  // Photoshop file, so a PDF beside an Illustrator candidate needs a keyword.
  return entry.isFile() && extname(entry.name).toLowerCase() === ".pdf" &&
    isPdfCandidate(entry.name) && !shouldSkipPath(join(dir, entry.name)) &&
    !dir.split(/[\\/]/).some((segment) => isFolderExcludedByRules(segment, activeRules));
}

function lowercaseStem(filename: string): string {
  return basename(filename, extname(filename)).toLowerCase();
}

// Recheck after discovery in case a PDF arrived before the Illustrator ingest.
export async function findEligiblePdfSibling(aiPath: string): Promise<string | undefined> {
  const stem = lowercaseStem(aiPath);
  if (!isPdfCandidate(`${stem}.pdf`)) return;
  const dir = dirname(aiPath);
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const sibling = entries.find((entry) =>
      lowercaseStem(entry.name) === stem && isEligiblePdfSibling(entry, dir)
    );
    return sibling && join(dir, sibling.name);
  } catch {
    // An unreadable or removed directory does not establish an eligible sibling.
  }
}

export interface FileCandidate {
  absolutePath: string;
  relativePath: string; // POSIX canonical (no leading slash)
  filename: string;
  fileType: "psd" | "ai" | "pdf" | "png" | "jpg";
  fileSize: number;
  modifiedAt: Date;
  fileCreatedAt: Date | null;
  /** NAS file identity (#1198 item 3); filled by the scanner, optional for tests. */
  nasVolume?: string;
  /** Inode as a decimal string (bigint-safe); optional for tests. */
  nasIno?: string | null;
}

/**
 * Validate that all configured scan roots exist and are readable directories.
 * Per WORKER_LOGIC §4.1: refuse to scan if any root is invalid.
 */
export async function validateScanRoots(counters: Counters, scanRoots?: string[], mountRoot?: string): Promise<boolean> {
  const roots = scanRoots ?? config.scanRoots;
  const effectiveMountRoot = mountRoot || config.nasContainerMountRoot;
  let allValid = true;

  for (const root of roots) {
    // Validate against NAS_CONTAINER_MOUNT_ROOT
    if (!root.startsWith(effectiveMountRoot)) {
      logger.error("Scan root is outside NAS_CONTAINER_MOUNT_ROOT", { root, mountRoot: effectiveMountRoot });
      counters.roots_invalid++;
      allValid = false;
      continue;
    }

    try {
      const s = await stat(root);
      if (!s.isDirectory()) {
        logger.error("Scan root is not a directory", { root });
        counters.roots_invalid++;
        allValid = false;
      }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        logger.error("Scan root does not exist", { root });
        counters.roots_invalid++;
      } else if (code === "EACCES") {
        logger.error("Scan root is not readable", { root });
        counters.roots_unreadable++;
      } else {
        logger.error("Scan root stat failed", { root, error: (e as Error).message });
        counters.roots_invalid++;
      }
      allValid = false;
    }
  }

  return allValid;
}

/**
 * Recursively scan directories and yield file candidates.
 * Per WORKER_LOGIC §4.2: do NOT follow symlinks.
 */
export interface ScanCallbacks {
  shouldAbort?: () => boolean;
  onDir?: (dirPath: string) => void;
  onSkippedDir?: (dirPath: string, reason: string) => void;
}

export async function* scanFiles(
  counters: Counters,
  scanRoots?: string[],
  callbacks?: ScanCallbacks,
  resumeFromDir?: string,
  mountRoot?: string,
): AsyncGenerator<FileCandidate> {
  resetSkipWarnings(); // Reset per-session dedup for skip warnings
  const roots = scanRoots ?? config.scanRoots;
  const effectiveMountRoot = mountRoot || config.nasContainerMountRoot;
  for (const root of roots) {
    if (callbacks?.shouldAbort?.()) return;
    yield* scanDirectory(root, counters, callbacks, root, resumeFromDir, effectiveMountRoot);
  }
}

async function* scanDirectory(
  dirPath: string,
  counters: Counters,
  callbacks?: ScanCallbacks,
  scanRoot?: string,
  resumeFromDir?: string,
  mountRoot?: string,
): AsyncGenerator<FileCandidate> {
  if (callbacks?.shouldAbort?.()) return;
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
    // readdir order is filesystem-defined. Crash-resume skips entries that
    // sort before the checkpoint, so the walk must visit them in sorted order
    // or unvisited directories are silently skipped.
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    callbacks?.onDir?.(dirPath);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EACCES") {
      counters.dirs_skipped_permission++;
      logger.warn("Directory not readable, skipping", { dirPath });
      callbacks?.onSkippedDir?.(dirPath, "EACCES");
    } else {
      logger.warn("Failed to read directory", { dirPath, error: (e as Error).message });
      callbacks?.onSkippedDir?.(dirPath, code || "unknown");
    }
    return;
  }

  // Only a PDF that passes the ingestion rules takes precedence over an .ai.
  const pdfBasenames = new Set(
    entries
      .filter((entry) => isEligiblePdfSibling(entry, dirPath))
      .map((entry) => lowercaseStem(entry.name)),
  );

  // A style's own folder with no .ai/.psd: its PDFs are the design, whatever their name.
  const anyPdfTaken = takesAnyPdfInFolder(
    dirPath.split(/[\\/]/).filter(Boolean),
    entries.filter((e) => e.isFile()).map((e) => e.name),
  );

  for (const entry of entries) {
    if (callbacks?.shouldAbort?.()) return;

    const fullPath = join(dirPath, entry.name);

    // §4.2: Do NOT follow symlinks
    // The directory entry already says so; no extra disk read per file.
    if (entry.isSymbolicLink()) continue;

    if (entry.isDirectory()) {
      // Skip excluded directories using centralized path-filters
      if (shouldSkipFolder(entry.name) || isFolderExcludedByRules(entry.name, activeRules)) {
        logger.debug("Skipping excluded directory", { dirPath: fullPath, folder: entry.name });
        counters.dirs_skipped_excluded++;
        continue;
      }

      // Resume support: if resumeFromDir is set and this is a top-level
      // subdirectory (one level below scan root), skip dirs that sort before it
      if (resumeFromDir && scanRoot && dirPath === scanRoot) {
        if (fullPath < resumeFromDir) {
          logger.debug("Skipping already-checkpointed directory", { dir: fullPath, resumeFrom: resumeFromDir });
          continue;
        }
      }
      yield* scanDirectory(fullPath, counters, callbacks, scanRoot, resumeFromDir, mountRoot);
      continue;
    }

    if (!entry.isFile()) continue;

    counters.files_total_encountered++;

    const ext = extname(entry.name).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      if (isJunkFile(entry.name, dirPath)) {
        counters.rejected_junk_file++;
      } else {
        counters.rejected_wrong_type++;
      }
      continue;
    }

    // Check full path for excluded segments (catches files nested inside excluded dirs)
    if (shouldSkipPath(fullPath, logger.warn)) {
      counters.rejected_junk_file++;
      continue;
    }

    if (isFilenameExcludedByRules(entry.name, activeRules)) {
      counters.rejected_wrong_type++;
      continue;
    }

    // PDF keyword filter: only accept PDFs matching specific document types,
    // or any PDF in a style folder that has no art file.
    if (ext === ".pdf" && !anyPdfTaken && !isPdfCandidate(entry.name)) {
      counters.rejected_wrong_type++;
      continue;
    }

    // Apply the shared raster filename rules to PNG and JPEG candidates.
    if (RASTER_EXTENSIONS.has(ext) && !isCompViewFilename(entry.name)) {
      counters.rejected_wrong_type++;
      continue;
    }

    if (ext === ".ai" && pdfBasenames.has(lowercaseStem(entry.name))) {
      counters.rejected_ai_has_pdf_sibling++;
      logger.debug("Skipping .ai with eligible .pdf sibling", { file: fullPath });
      continue;
    }

    counters.files_checked++;

    try {
      // The NUMBER stat is the contract for mtime/size/birthtime: its Date
      // rounding matches every stored modified_at. A bigint stat rounds
      // fractional milliseconds differently (±1ms on ~half of all files),
      // which made every file look changed and re-ingested the whole catalog
      // (2026-11-20, bridge 1.16.34). The inode comes from a separate bigint
      // stat — it must not lose precision past 2^53 (#1198 item 3).
      const s = await stat(fullPath);
      const sBig = await stat(fullPath, { bigint: true });

      // Build canonical relative path (POSIX, no leading slash) per PATH_UTILS.md §1
      const effectiveRoot = mountRoot || config.nasContainerMountRoot;
      let relPath = relative(effectiveRoot, fullPath);
      relPath = relPath.split("\\").join("/"); // Ensure POSIX
      if (relPath.startsWith("/")) relPath = relPath.slice(1);

      const fileType: "psd" | "ai" | "pdf" | "png" | "jpg" =
        ext === ".psd" ? "psd" : ext === ".ai" ? "ai" : ext === ".png" ? "png" : RASTER_EXTENSIONS.has(ext) ? "jpg" : "pdf";

      const candidate: FileCandidate = {
        absolutePath: fullPath,
        relativePath: relPath,
        filename: basename(entry.name),
        fileType,
        fileSize: s.size,
        // modifiedAt = mtime (last content modification, NOT access time)
        // fileCreatedAt = birthtime (original creation time, may be null on Linux)
        // We intentionally do NOT use atime (last access time) as it changes on read
        modifiedAt: s.mtime,
        fileCreatedAt: s.birthtime?.getFullYear() > 1970 ? s.birthtime : null,
        nasVolume: volumeKeyOf(effectiveRoot),
        nasIno: inodeKey(sBig.ino),
      };

      counters.candidates_found++;
      yield candidate;
    } catch (e) {
      counters.files_stat_failed++;
      logger.warn("Failed to stat file", { fullPath, error: (e as Error).message });
    }
  }
}
