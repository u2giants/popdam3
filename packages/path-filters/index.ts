/**
 * Which folders and files the agents skip.
 *
 * The names live in supabase/functions/_shared/path-rules.json, which also lists
 * what the server refuses and where the two differ. This file only applies them.
 *
 * Rules:
 *   Rule A — skip any folder whose name starts with one of the prefixes
 *   Rule B — skip any folder whose name exactly matches the blocklist (case-insensitive)
 *
 * Both rules are applied at every depth level, not just the root.
 * All matching is case-insensitive to handle Windows, macOS, and Synology inconsistencies.
 * Both forward-slash and backslash path separators are handled.
 *
 * @module path-filters
 */

import { PATH_RULES } from "./path-rules.generated";

const BLOCKLIST = new Set<string>([...PATH_RULES.folders.everyProgram, ...PATH_RULES.folders.agentsOnly]);
const SKIP_PREFIXES: readonly string[] = PATH_RULES.agentFolderPrefixes;
const JUNK_FILENAMES = new Set<string>([...PATH_RULES.junkFiles.everyProgram, ...PATH_RULES.junkFiles.scannerAndCleanupOnly]);

// ── Per-session dedup for warning logs ──────────────────────────────

let warnedPaths = new Set<string>();

/**
 * Reset the per-session warning dedup set.
 * Call this at the start of each scan session so the first skip
 * in a new session is logged.
 */
export function resetSkipWarnings(): void {
  warnedPaths = new Set();
}

/**
 * Returns true if a single folder name should be excluded.
 * Case-insensitive. Handles both Rule A (prefix) and Rule B (blocklist).
 */
export function shouldSkipFolder(folderName: string): boolean {
  if (!folderName) return false;

  // Rule A: prefix check
  const firstChar = folderName[0];
  if (SKIP_PREFIXES.includes(firstChar)) return true;

  // Rule B: blocklist exact match (case-insensitive)
  if (BLOCKLIST.has(folderName.toLowerCase())) return true;

  return false;
}

/**
 * Returns true for system and temporary files, by the file's own name or by the
 * macOS archive marker in its folder. Junk names match exactly, letter case included.
 */
export function isJunkFile(filename: string, dirPath: string): boolean {
  return PATH_RULES.junkFilePrefixes.some((prefix) => filename.startsWith(prefix)) ||
    JUNK_FILENAMES.has(filename) ||
    dirPath.includes(PATH_RULES.junkPathText);
}

/**
 * Returns true if ANY segment of the given path matches the exclusion rules.
 * Works with both forward-slash and backslash separators.
 *
 * @param fullPath - Absolute or relative path to check (e.g. "Z:\\Library\\@eaDir\\subfolder\\file.tif")
 * @param logFn   - Optional logger function(msg, meta) called once per unique skipped path per session.
 *                  The caller should pass their structured logger's .warn method.
 */
export function shouldSkipPath(
  fullPath: string,
  logFn?: (msg: string, meta: Record<string, unknown>) => void,
): boolean {
  // Normalize separators and split
  const segments = fullPath.replace(/\\/g, "/").split("/").filter(Boolean);

  for (const [index, seg] of segments.entries()) {
    // The last segment is a file. Folder rules do not apply to it, except that
    // hidden files (.DS_Store, ._foo.psd) are never artwork.
    const isFile = index === segments.length - 1;
    if (isFile ? seg.startsWith(".") : shouldSkipFolder(seg)) {
      // Log once per unique path per session
      if (logFn && !warnedPaths.has(fullPath)) {
        warnedPaths.add(fullPath);
        logFn("Path skipped by exclusion filter", {
          path: fullPath,
          matchedSegment: seg,
        });
      }
      return true;
    }
  }

  return false;
}

/**
 * Convenience: check a canonical relative_path from the database.
 * Same as shouldSkipPath but named for clarity in edge-function context.
 */
export function isExcludedRelativePath(
  relativePath: string,
  logFn?: (msg: string, meta: Record<string, unknown>) => void,
): boolean {
  return shouldSkipPath(relativePath, logFn);
}
