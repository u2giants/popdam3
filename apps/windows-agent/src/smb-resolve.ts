/**
 * Resolve a NAS path to the exact name the Windows SMB client lists.
 *
 * Samba's catia/fruit mapping, and any other name translation on the share, can
 * change how a file name looks to Windows. Constructing the path from the
 * database name can then miss the file even though it is there. When the
 * constructed path does not exist, list the parent folder and match by normalized
 * name, then open the name that is actually listed.
 */
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { logger } from "./common/logger.js";

/** Windows path rules are used on every platform so the resolver behaves the same under test. */
const win = path.win32;

/**
 * Windows MAX_PATH (260) applies to fs calls unless the path uses the extended-length prefix.
 * Long NAS paths (over 230 characters) must be prefixed for existsSync/readdirSync/statSync.
 */
export function longPath(p: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== "win32" || p.startsWith("\\\\?\\")) return p;
  if (/^[A-Za-z]:\\/.test(p)) return "\\\\?\\" + p;
  if (p.startsWith("\\\\")) return "\\\\?\\UNC\\" + p.slice(2);
  return p;
}

/** Private-use code points Samba catia uses for characters Windows forbids. */
const CATIA_TO_ASCII: Record<string, string> = {
  "\uF022": '"',
  "\uF02A": "*",
  "\uF03A": ":",
  "\uF03C": "<",
  "\uF03E": ">",
  "\uF03F": "?",
  "\uF05C": "\\",
  "\uF07C": "|",
};

/** Map private-use catia characters back to ASCII. */
export function normalizeSmbName(name: string): string {
  let out = "";
  for (const ch of name) out += CATIA_TO_ASCII[ch] ?? ch;
  return out;
}

/**
 * Pick the listed name whose normalized form equals the requested normalized name.
 * No loose matching: on the NAS `10"Wall.psd` and `10Wall.psd` are different files,
 * so a near match must never stand in for the requested file.
 */
export function matchSmbName(requested: string, listed: string[]): string | null {
  const want = normalizeSmbName(requested);
  const exact = listed.filter((n) => normalizeSmbName(n) === want);
  return exact.length === 1 ? exact[0] : null;
}

/** NAS-reported size and modified time for the asset being rendered. */
export interface ExpectedFile {
  size: number;
  mtimeMs: number;
}

/** Strict Windows 8.3 short-name pattern (e.g. `4TQCYS~A.AI`, `1736GU~Y`). */
const SHORT_NAME_RE = /^[A-Z0-9_$%'@{}!#()&^-]{1,7}~[A-Z0-9]{1,6}(\.[A-Z0-9_$%'@{}!#()&^-]{1,3})?$/;

/**
 * Return true only for valid Windows 8.3 short names (base before `.` at most 8 chars).
 * Rejects ordinary designer names with `~` such as `~tmp`, `my~notes`, or lowercase names.
 */
export function isShortName(name: string): boolean {
  const dot = name.indexOf(".");
  const baseLength = dot === -1 ? name.length : dot;
  return baseLength <= 8 && SHORT_NAME_RE.test(name);
}

/**
 * When Samba lists a long name only as an 8.3 short name, pick the entry whose size and
 * modified time equal the NAS values. Restricted to mangled names with the same extension.
 * Returns null unless exactly one entry matches (refuses 0 and more-than-one).
 */
export function matchMangledFile(
  requested: string,
  listed: string[],
  statOf: (name: string) => { size: number; mtimeMs: number },
  expected: ExpectedFile,
): string | null {
  const ext = win.extname(requested).toLowerCase();
  if (!ext) return null;
  const hits = listed.filter((n) => {
    if (!isShortName(n) || win.extname(n).toLowerCase() !== ext) return false;
    try {
      const st = statOf(n);
      return st.size === expected.size && Math.abs(st.mtimeMs - expected.mtimeMs) <= 2000;
    } catch {
      return false;
    }
  });
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Split a Windows path into its root (drive `Z:\` or UNC `\\host\share\`) and the
 * segments under it. Returns null when the path has neither form.
 */
export function splitSmbRoot(windowsPath: string): { root: string; segments: string[] } | null {
  const drive = /^[A-Za-z]:\\/.exec(windowsPath);
  const unc = /^\\\\[^\\]+\\[^\\]+\\/.exec(windowsPath);
  const root = drive ? drive[0] : unc ? unc[0] : null;
  if (!root) return null;
  return { root, segments: windowsPath.slice(root.length).split("\\").filter((p) => p.length > 0) };
}

/** File-system calls the resolver needs; injectable so tests can model an SMB listing. */
export interface SmbFs {
  exists(p: string): boolean;
  list(p: string): string[];
  stat(p: string): { size: number; mtimeMs: number; isDirectory: boolean };
}

const realFs: SmbFs = {
  exists: (p) => existsSync(longPath(p)),
  list: (p) => readdirSync(longPath(p)),
  stat: (p) => {
    const st = statSync(longPath(p));
    return { size: st.size, mtimeMs: st.mtimeMs, isDirectory: st.isDirectory() };
  },
};

/** Upper bound on mangled folder candidates probed for one segment. */
const MAX_MANGLED_DIR_CANDIDATES = 64;
/** Maximum total `list` + `stat` SMB calls per resolution. */
const MAX_SMB_CALLS = 500;
/** Maximum mangled-folder probing depth per branch. */
const MAX_MANGLED_DEPTH = 3;

interface ResolveBudget {
  calls: number;
  depth: number;
  exhausted: boolean;
}

function consumeCall(budget: ResolveBudget): boolean {
  if (budget.calls <= 0) {
    budget.exhausted = true;
    return false;
  }
  budget.calls -= 1;
  return true;
}

/**
 * Resolve `segments[i..]` under `cur`. Returns the full listed path, or null.
 *
 * Without catia, Samba shows a folder whose name has a forbidden character (e.g.
 * `12"`) only as an 8.3 name such as `1736GU~Y`. A folder has no size to match, so
 * each mangled folder is probed: it is accepted only when exactly one of them
 * contains the rest of the path.
 */
function resolveFrom(
  fs: SmbFs,
  cur: string,
  segments: string[],
  i: number,
  expected: ExpectedFile | undefined,
  budget: ResolveBudget,
): string | null {
  if (i === segments.length) return cur;
  const seg = segments[i];
  const last = i === segments.length - 1;
  const direct = win.join(cur, seg);
  if (fs.exists(direct)) return resolveFrom(fs, direct, segments, i + 1, expected, budget);
  if (!consumeCall(budget)) return null;
  let listed: string[];
  try {
    listed = fs.list(cur);
  } catch {
    return null;
  }
  const named = matchSmbName(seg, listed);
  if (named) return resolveFrom(fs, win.join(cur, named), segments, i + 1, expected, budget);
  if (last) {
    if (!expected) return null;
    const m = matchMangledFile(
      seg,
      listed,
      (n) => {
        if (!consumeCall(budget)) throw new Error("SMB call budget exhausted");
        return fs.stat(win.join(cur, n));
      },
      expected,
    );
    return !budget.exhausted && m ? win.join(cur, m) : null;
  }
  if (budget.depth <= 0) return null;
  const dirs: string[] = [];
  for (const n of listed) {
    if (!isShortName(n)) continue;
    if (!consumeCall(budget)) return null;
    try {
      if (fs.stat(win.join(cur, n)).isDirectory) {
        dirs.push(n);
        if (dirs.length > MAX_MANGLED_DIR_CANDIDATES) return null;
      }
    } catch {
      // Unreadable entry cannot be verified as a directory; skip it.
    }
  }
  if (dirs.length === 0) return null;
  const hits: string[] = [];
  for (const d of dirs) {
    if (budget.calls <= 0) {
      budget.exhausted = true;
      return null;
    }
    budget.depth -= 1;
    let r: string | null = null;
    try {
      r = resolveFrom(fs, win.join(cur, d), segments, i + 1, expected, budget);
    } catch {
      r = null;
    } finally {
      budget.depth += 1;
    }
    if (budget.exhausted) return null;
    if (r !== null) hits.push(r);
  }
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Return the path with each segment replaced by the name the share actually lists.
 * Returns the input unchanged when it already exists or when a segment cannot be matched.
 * Never throws; unexpected errors are logged once at warn and return the input unchanged.
 */
export function resolveExistingSmbPath(windowsPath: string, expected?: ExpectedFile, fs: SmbFs = realFs): string {
  try {
    if (fs.exists(windowsPath)) return windowsPath;
    const split = splitSmbRoot(windowsPath);
    if (!split) return windowsPath;
    const budget: ResolveBudget = { calls: MAX_SMB_CALLS, depth: MAX_MANGLED_DEPTH, exhausted: false };
    return resolveFrom(fs, split.root, split.segments, 0, expected, budget) ?? windowsPath;
  } catch (err) {
    logger.warn("SMB path resolution failed; falling back to input path", {
      windowsPath,
      error: err instanceof Error ? err.message : String(err),
    });
    return windowsPath;
  }
}
