/**
 * TIFF compression and removal of kept originals, on the main file server (#2543).
 *
 * The artwork is rewritten in place, never replaced by another file: its creation
 * date, owner and rights belong to the file on disk and stay as they are. A full
 * copy of the original is made and compared first, and goes only after the rewritten
 * file is proven against it (#2318). Working files end in .tmp, which the sync to
 * the second file server skips.
 */
import type { Stats } from "node:fs";
import { createReadStream } from "node:fs";
import { chown, open, stat, unlink, utimes } from "node:fs/promises";
import path from "node:path";
import sharp, { type SharpOptions } from "sharp";
import { computeContentSha256 } from "./content-sha256.js";
import { recompressTiff, TiffUnsupportedError, verifyTiffLossless } from "./tiff-lossless.js";

// Print files can carry any number of spot-colour channels. Newer versions of the
// library refuse more than five unless told otherwise (#2036).
const ANY_CHANNELS = { limitInputChannels: false } as SharpOptions;

// The library's cache knows files by name, and these files change under the same name.
sharp.cache(false);

/** Dates are put back with less than this much rounding. */
const DATE_TOLERANCE_MS = 1;

export interface TiffJobResult {
  success: boolean;
  error?: string;
  new_file_size?: number;
  new_filename?: string;
  new_file_modified_at?: string;
  new_file_created_at?: string;
  original_backed_up?: boolean;
  original_deleted?: boolean;
}

export const failed = (error: string): TiffJobResult => ({ success: false, error });
const leftUnchanged = (reason: string) => failed(`Left unchanged: ${reason}`);
const message = (e: unknown) => (e as Error).message;
const hasCode = (e: unknown, code: string) => (e as NodeJS.ErrnoException).code === code;

/** Where "Test" keeps the original. */
export function keptOriginalPath(filePath: string): string {
  const { dir, name, ext } = path.parse(filePath);
  return path.join(dir, `${name}_big${ext}`);
}

const unchangedSince = (a: Stats, b: Stats) => a.size === b.size && a.mtimeMs === b.mtimeMs && a.ino === b.ino;

async function sameContent(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([computeContentSha256(a), computeContentSha256(b)]);
  return x !== null && x === y;
}

/**
 * Write the content of one file into another and onto the disk. "wx" makes a new
 * file, "r+" rewrites an existing one. Node's own copyFile also sets the access
 * mode, which on a Synology removes the file's permission list.
 */
export async function copyContent(from: string, to: string, flags: "wx" | "r+"): Promise<void> {
  const target = await open(to, flags);
  try {
    // On an open file, writeFile continues where the last one ended.
    for await (const chunk of createReadStream(from, { highWaterMark: 1 << 20 })) await target.writeFile(chunk);
    await target.truncate((await stat(from)).size);
    await target.sync();
  } finally {
    await target.close();
  }
}

/** Rewrite the artwork with other content and put its dates back. */
async function rewrite(from: string, filePath: string, dates: Stats, copy: typeof copyContent): Promise<Stats> {
  await copy(from, filePath, "r+");
  await utimes(filePath, dates.atimeMs / 1000, dates.mtimeMs / 1000);
  const now = await stat(filePath);
  if (Math.abs(now.mtimeMs - dates.mtimeMs) > DATE_TOLERANCE_MS) throw new Error("the modified date could not be put back");
  return now;
}

/**
 * Compress one TIFF. "test" keeps the original beside it with _big in its name;
 * "process" removes the copy of the original once the result is proven.
 */
export async function compressTiff(
  filePath: string,
  mode: "test" | "process",
  copy: typeof copyContent = copyContent,
): Promise<TiffJobResult> {
  const compressed = `${filePath}.popdam_new.tmp`;
  try {
    const before = await stat(filePath);
    // Left by an interrupted run; the name is only ever ours.
    await unlink(compressed).catch(() => {});
    try {
      await recompressTiff(filePath, compressed);
    } catch (e) {
      if (e instanceof TiffUnsupportedError) return leftUnchanged(e.message);
      throw e;
    }

    // Never install a result that is not the same picture, byte for byte (#2318),
    // or that an ordinary image library cannot open with every page (#1077).
    let check: { ok: boolean; reason?: string } = await verifyTiffLossless(filePath, compressed);
    if (check.ok) check = await verifyTiffPagesPreserved(filePath, compressed);
    if (!check.ok) return leftUnchanged(`the compressed copy did not match the original (${check.reason})`);

    if ((await stat(compressed)).size >= before.size) {
      return {
        success: true,
        error: "Compressed file not smaller than original — skipped",
        new_file_size: before.size,
        new_filename: path.basename(filePath),
        new_file_modified_at: before.mtime.toISOString(),
        original_backed_up: false,
        original_deleted: false,
      };
    }
    return await install(filePath, compressed, before, mode, copy);
  } catch (e) {
    return failed(message(e));
  } finally {
    await unlink(compressed).catch(() => {});
  }
}

async function install(
  filePath: string,
  compressed: string,
  before: Stats,
  mode: "test" | "process",
  copy: typeof copyContent,
): Promise<TiffJobResult> {
  const original = mode === "test" ? keptOriginalPath(filePath) : `${filePath}.popdam_original.tmp`;
  const originalName = path.basename(original);

  // ── Step 1: a full copy of the original, compared before the artwork is touched ──
  try {
    await copy(filePath, original, "wx");
  } catch (e) {
    if (hasCode(e, "EEXIST")) {
      return leftUnchanged(mode === "test"
        ? `there is already a file named ${originalName} beside it`
        : `an earlier run was stopped halfway and left ${originalName} beside it. Compare the two before removing either`);
    }
    await unlink(original).catch(() => {});
    throw e;
  }
  try {
    await utimes(original, before.atimeMs / 1000, before.mtimeMs / 1000);
    await chown(original, before.uid, before.gid);
    const copied = await sameContent(filePath, original);
    const saved = !unchangedSince(before, await stat(filePath));
    if (saved || !copied) {
      await unlink(original);
      return leftUnchanged(
        saved ? "someone saved the file while it was being compressed. Try again" : "the original could not be copied first",
      );
    }
  } catch (e) {
    await unlink(original).catch(() => {});
    throw e;
  }

  // ── Step 2: rewrite the artwork in place and prove it against that copy ──
  let installed: Stats | null = null;
  let problem: string;
  try {
    installed = await rewrite(compressed, filePath, before, copy);
    const check = await verifyTiffLossless(original, filePath);
    if (check.ok && unchangedSince(installed, await stat(filePath))) {
      // The artwork is proven. A copy that cannot be removed is reported, not undone.
      const leftover = mode === "test" ? null : await unlink(original).then(() => null, message);
      return {
        success: true,
        ...(leftover && { error: `Compressed, but ${originalName} could not be removed (${leftover})` }),
        new_file_size: installed.size,
        new_filename: path.basename(filePath),
        new_file_modified_at: installed.mtime.toISOString(),
        original_backed_up: mode === "test",
        original_deleted: mode === "process" && !leftover,
      };
    }
    problem = `the installed file did not match the original (${check.reason ?? "it changed during the check"})`;
  } catch (e) {
    problem = `the compressed file could not be installed (${message(e)})`;
  }

  // ── Step 3: put the original back, unless someone saved a newer file meanwhile ──
  try {
    if (installed && !unchangedSince(installed, await stat(filePath))) {
      return failed(`Someone saved the file just after it was compressed. Their file was kept, and the original is in ${originalName}`);
    }
    await rewrite(original, filePath, before, copy);
    if (!(await sameContent(original, filePath))) throw new Error("the content differs");
    await unlink(original);
    return leftUnchanged(problem);
  } catch (e) {
    return failed(`${problem}, and the original could not be put back (${message(e)}). The original is in ${originalName}`);
  }
}

/** Remove the original that "Test" kept, only while the compressed file still holds everything in it. */
export async function deleteKeptOriginal(filePath: string): Promise<TiffJobResult> {
  const original = keptOriginalPath(filePath), originalName = path.basename(original);
  try {
    const [keptBefore, fileBefore] = [await stat(original), await stat(filePath)];
    const check = await verifyTiffLossless(original, filePath);
    if (!check.ok) return failed(`Original kept: the compressed file does not match it (${check.reason})`);
    if (!unchangedSince(keptBefore, await stat(original)) || !unchangedSince(fileBefore, await stat(filePath))) {
      return failed("Original kept: a file changed during the check. Try again");
    }
    await unlink(original);
    return { success: true, original_deleted: true };
  } catch (e) {
    if (hasCode(e, "ENOENT")) return failed(`Nothing deleted: the file or ${originalName} is no longer there`);
    return failed(`Original kept: ${message(e)}`);
  }
}

/**
 * Second opinion on a compressed TIFF from an ordinary image library: it opens,
 * and every page has the same description and looks the same. This never replaces
 * verifyTiffLossless, the exact comparison of the stored bytes: a decoded picture
 * hides lost colours (#2318).
 */
export async function verifyTiffPagesPreserved(
  originalPath: string,
  compressedPath: string,
): Promise<{ ok: boolean; reason?: string; originalPages?: number; compressedPages?: number }> {
  try {
    const read = (file: string, page = 0) => sharp(file, { ...ANY_CHANNELS, page, limitInputPixels: false });
    const originalPages = (await read(originalPath).metadata()).pages ?? 1;
    const compressedPages = (await read(compressedPath).metadata()).pages ?? 1;
    if (originalPages !== compressedPages) {
      return { ok: false, reason: `page count ${compressedPages} != original ${originalPages}`, originalPages, compressedPages };
    }
    for (let page = 0; page < originalPages; page++) {
      const describe = async (file: string) => {
        const { width, height, space, channels, depth, density, hasProfile, hasAlpha, orientation, icc } =
          await read(file, page).metadata();
        return JSON.stringify([width, height, space, channels, depth, density, hasProfile, hasAlpha, orientation, icc?.toString("base64")]);
      };
      if (await describe(originalPath) !== await describe(compressedPath)) {
        return { ok: false, reason: `page ${page + 1} dimensions, colours or resolution differ`, originalPages, compressedPages };
      }
      // Reads every pixel, but holds only the small picture. The library's own statistics
      // fail on more than four channels in the version used here.
      const picture = (file: string) => read(file, page).resize(256, 256, { fit: "fill" }).raw({ depth: "ushort" }).toBuffer();
      if (!(await picture(originalPath)).equals(await picture(compressedPath))) {
        return { ok: false, reason: `page ${page + 1} pixel content differs`, originalPages, compressedPages };
      }
    }
    return { ok: true, originalPages, compressedPages };
  } catch (e) {
    return { ok: false, reason: `verification error: ${(e as Error).message}` };
  }
}
