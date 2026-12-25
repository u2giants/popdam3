/**
 * Which files and folders the edge functions refuse.
 *
 * The names live in path-rules.json, which also lists what the agents skip and
 * where the two differ. This file only builds the server's sets from it.
 */
import { PATH_RULES } from "./path-rules.generated.ts";

const { folders, junkFiles, junkFilePrefixes, junkPathText } = PATH_RULES;

const EXCLUDED_FOLDERS = new Set<string>([...folders.everyProgram, ...folders.serverOnly].map((name) => name.toUpperCase()));
const AGENT_EXCLUDED_FOLDERS = new Set<string>(
  [...folders.everyProgram, ...folders.agentsOnly].map((name) => name.toUpperCase()),
);
const AGENT_FOLDER_PREFIXES: readonly string[] = PATH_RULES.agentFolderPrefixes;

/** Junk file names refused at ingest. */
export const JUNK_FILENAMES: ReadonlySet<string> = new Set<string>(junkFiles.everyProgram);

/** Junk file names removed from the render queue by the clean-up action. */
export const CLEANUP_JUNK_FILENAMES: ReadonlySet<string> = new Set<string>([
  ...junkFiles.everyProgram,
  ...junkFiles.scannerAndCleanupOnly,
]);

/** macOS resource forks (`._name`) and temporary files (`~name`, `~$name`). */
export function isJunkPrefix(filename: string): boolean {
  return junkFilePrefixes.some((prefix) => filename.startsWith(prefix));
}

/** Check a file by its own name, and by the macOS archive marker anywhere in its path. */
export function isJunkFile(filename: string, relativePath: string, names: ReadonlySet<string> = JUNK_FILENAMES): boolean {
  return isJunkPrefix(filename) || names.has(filename) || relativePath.includes(junkPathText);
}

/** Check if a directory name is excluded, in any letter case. */
export function isExcludedDirectory(dirname: string): boolean {
  return EXCLUDED_FOLDERS.has(dirname.toUpperCase());
}

/**
 * Check if a relative path contains any excluded directory.
 * Directory rules apply to folder segments only: the last segment is a
 * file name (e.g. a file named "TEMP" is not an excluded directory).
 */
export function isExcludedRelativePath(relativePath: string): boolean {
  return relativePath.split("/").slice(0, -1).some(isExcludedDirectory);
}

/**
 * Check if a relative path would be skipped by the Windows/bridge agent's
 * path filter (`packages/path-filters` `shouldSkipPath`) or junk-file check.
 */
export function isAgentExcludedRelativePath(relativePath: string): boolean {
  const segments = relativePath.replace(/\\/g, "/").split("/").filter(Boolean);
  if (segments.length === 0) return true;
  for (const [index, seg] of segments.entries()) {
    const isFile = index === segments.length - 1;
    if (isFile) {
      if (seg.startsWith(".") || isJunkFile(seg, relativePath, CLEANUP_JUNK_FILENAMES)) return true;
    } else if (AGENT_FOLDER_PREFIXES.includes(seg[0]) || AGENT_EXCLUDED_FOLDERS.has(seg.toUpperCase())) {
      return true;
    }
  }
  return false;
}
