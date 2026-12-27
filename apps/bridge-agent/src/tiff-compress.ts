/**
 * TIFF compression and removal of kept originals, on the main file server (#2543).
 *
 * The artwork is rewritten in place, never replaced by another file: its creation
 * date, owner and rights belong to the file on disk and stay as they are. A full
 * copy of the original is made and compared first, and goes only after the rewritten
 * file is proven against it (#2318). A restart in between puts the original back
 * (recoverInterrupted). Working files end in .tmp, which the sync to the second file
 * server skips.
 */
import type { Stats } from "node:fs";
import { createReadStream } from "node:fs";
import { chown, open, rename, stat, unlink, utimes } from "node:fs/promises";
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

// Working files of a job, beside the artwork. The name of the original's copy is given
// only to a full, compared copy, so that a restart can rely on it.
const compressedPath = (filePath: string) => `${filePath}.popdam_new.tmp`;
const originalPath = (filePath: string) => `${filePath}.popdam_original.tmp`;
const partialPath = (filePath: string) => `${filePath}.popdam_copying.tmp`;

/** The two steps that write, replaceable by tests. */
export interface TiffIo {
  copyToNew: typeof copyToNew;
  rewrite: typeof rewrite;
}

const unchangedSince = (a: Stats, b: Stats) => a.size === b.size && a.mtimeMs === b.mtimeMs && a.ino === b.ino;

async function sameContent(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([computeContentSha256(a), computeContentSha256(b)]);
  return x !== null && x === y;
}

/**
 * Copy a file to a new one and onto the disk. Node's own copyFile also sets the
 * access mode, which on a Synology removes the file's permission list.
 */
export async function copyToNew(from: string, to: string): Promise<void> {
  const target = await open(to, "wx");
  try {
    // On an open file, writeFile continues where the last one ended.
    for await (const chunk of createReadStream(from, { highWaterMark: 1 << 20 })) await target.writeFile(chunk);
    await target.sync();
  } finally {
    await target.close();
  }
}

class SavedMeanwhileError extends Error {
  constructor() {
    super("someone saved the file");
  }
}

/**
 * Rewrite the artwork with other content and put its dates back. `expected` is the
 * file as last seen; `wrote` gets every later state of our own making. Writing stops
 * as soon as the file changes in any other way, so a newer save is not covered.
 */
export async function rewrite(from: string, filePath: string, expected: Stats, dates: Stats, wrote: (now: Stats) => void): Promise<void> {
  const target = await open(filePath, "r+");
  let last = expected;
  try {
    const untouched = async () => {
      if (!unchangedSince(last, await target.stat())) throw new SavedMeanwhileError();
    };
    const note = async () => wrote(last = await target.stat());
    for await (const chunk of createReadStream(from, { highWaterMark: 1 << 20 })) {
      await untouched();
      try {
        await target.writeFile(chunk);
      } finally {
        await note(); // Also after a write that failed halfway: that part is ours too.
      }
    }
    await untouched();
    await target.truncate((await stat(from)).size);
    await target.sync();
    await note();
  } finally {
    await target.close();
  }
  // By name: a program that saves by swapping files has put another file here.
  if (!unchangedSince(last, await stat(filePath))) throw new SavedMeanwhileError();
  await utimes(filePath, dates.atimeMs / 1000, dates.mtimeMs / 1000);
  const now = await stat(filePath);
  if (now.ino !== last.ino || now.size !== last.size) throw new SavedMeanwhileError();
  wrote(now);
  if (Math.abs(now.mtimeMs - dates.mtimeMs) > DATE_TOLERANCE_MS) throw new Error("the modified date could not be put back");
}

/** Put a renamed file's new name onto the disk. Windows, used only for tests, cannot do this. */
async function syncFolder(filePath: string): Promise<void> {
  if (process.platform === "win32") return;
  const folder = await open(path.dirname(filePath), "r");
  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}

const exists = (file: string) => stat(file).then(() => true, (e) => {
  if (hasCode(e, "ENOENT")) return false;
  throw e;
});

/**
 * Compress one TIFF. "test" keeps the original beside it with _big in its name;
 * "process" removes the copy of the original once the result is proven.
 */
export async function compressTiff(
  filePath: string,
  mode: "test" | "process",
  io: TiffIo = { copyToNew, rewrite },
): Promise<TiffJobResult> {
  const compressed = compressedPath(filePath);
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
    return await install(filePath, compressed, before, mode, io);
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
  io: TiffIo,
): Promise<TiffJobResult> {
  const original = originalPath(filePath), partial = partialPath(filePath), kept = keptOriginalPath(filePath);
  const originalName = path.basename(original);
  const keptExists = `there is already a file named ${path.basename(kept)} beside it`;

  // ── Step 1: a full copy of the original, compared before the artwork is touched ──
  if (mode === "test" && await exists(kept)) return leftUnchanged(keptExists);
  if (await exists(original)) {
    return leftUnchanged(`an earlier run was stopped halfway and left ${originalName} beside it. Compare the two before removing either`);
  }
  try {
    await unlink(partial).catch(() => {});
    await io.copyToNew(filePath, partial);
    await utimes(partial, before.atimeMs / 1000, before.mtimeMs / 1000);
    await chown(partial, before.uid, before.gid);
    const copied = await sameContent(filePath, partial);
    if (!unchangedSince(before, await stat(filePath))) return leftUnchanged("someone saved the file while it was being compressed. Try again");
    if (!copied) return leftUnchanged("the original could not be copied first");
    await rename(partial, original);
    await syncFolder(original);
  } finally {
    await unlink(partial).catch(() => {});
  }

  // ── Step 2: rewrite the artwork in place and prove it against that copy ──
  let ours = before;
  const wrote = (now: Stats) => void (ours = now);
  let problem: string;
  try {
    await io.rewrite(compressed, filePath, before, before, wrote);
    const check = await verifyTiffLossless(original, filePath);
    if (check.ok && unchangedSince(ours, await stat(filePath))) {
      if (mode === "test" && await exists(kept)) throw new Error(keptExists);
      // The artwork is proven. A copy that cannot be removed is reported, not undone.
      const leftover = await (mode === "test" ? rename(original, kept) : unlink(original)).then(() => null, message);
      return {
        success: true,
        ...(leftover && { error: `Compressed, but the original is still in ${originalName} (${leftover})` }),
        new_file_size: ours.size,
        new_filename: path.basename(filePath),
        new_file_modified_at: ours.mtime.toISOString(),
        original_backed_up: mode === "test" && !leftover,
        original_deleted: mode === "process" && !leftover,
      };
    }
    problem = `the installed file did not match the original (${check.reason ?? "it changed during the check"})`;
  } catch (e) {
    problem = `the compressed file could not be installed (${message(e)})`;
  }

  // ── Step 3: put the original back, but never over a file that someone else saved ──
  const saved = `Someone saved the file while it was being compressed. Their file was kept; open it to check it. The original is in ${originalName}`;
  try {
    if (!unchangedSince(ours, await stat(filePath))) return failed(saved);
    await putBack(filePath, ours, wrote, io);
    return leftUnchanged(problem);
  } catch (e) {
    if (e instanceof SavedMeanwhileError) return failed(saved);
    return failed(`${problem}, and the original could not be put back (${message(e)}). The original is in ${originalName}`);
  }
}

/** Write the copy of the original back into the artwork, compare, then remove the copy. */
async function putBack(filePath: string, expected: Stats, wrote: (now: Stats) => void, io: TiffIo): Promise<void> {
  const original = originalPath(filePath);
  await io.rewrite(original, filePath, expected, await stat(original), wrote);
  if (!(await sameContent(original, filePath))) throw new Error("the content differs");
  await unlink(original);
}

/**
 * After a restart during a job: if the rewrite was cut off, put the original back.
 * This happens only while the file holds nothing but parts of the original and of our
 * compressed version. Anything else was saved by someone since, and stays.
 */
export async function recoverInterrupted(filePath: string, io: TiffIo = { copyToNew, rewrite }): Promise<TiffJobResult> {
  const original = originalPath(filePath), compressed = compressedPath(filePath), name = path.basename(original);
  const restarted = "The agent restarted during this job";
  try {
    if (await exists(original)) {
      const now = await stat(filePath);
      if (!(await sameContent(original, filePath)) && !(await holdsOnly(filePath, original, compressed))) {
        return failed(`${restarted}, and someone saved the file since. Their file was kept; the original is in ${name}. Compare the two before removing either`);
      }
      await putBack(filePath, now, () => {}, io);
    }
    await unlink(compressed).catch(() => {});
    await unlink(partialPath(filePath)).catch(() => {});
    return failed(`${restarted}. Run it again`);
  } catch (e) {
    return failed(`${restarted}, and the file could not be put in order (${message(e)}). If ${name} is beside it, that is the original`);
  }
}

/** Whether every 4 KB block of a file is that of the original or of the compressed version. */
async function holdsOnly(filePath: string, original: string, compressed: string): Promise<boolean> {
  if (!(await exists(compressed))) return false;
  const BLOCK = 4096, STEP = 1 << 20;
  const files = [await open(filePath, "r")];
  try {
    files.push(await open(original, "r"), await open(compressed, "r"));
    const buffers = files.map(() => Buffer.alloc(STEP));
    const size = (await files[0].stat()).size;
    for (let at = 0; at < size; at += STEP) {
      const [file, old, small] = await Promise.all(files.map(async (f, i) => {
        let got = 0;
        for (let n = 1; n > 0 && got < STEP; got += n) n = (await f.read(buffers[i], got, STEP - got, at + got)).bytesRead;
        return buffers[i].subarray(0, got);
      }));
      for (let start = 0; start < file.length; start += BLOCK) {
        const part = file.subarray(start, start + BLOCK);
        const before = old.subarray(start, start + BLOCK), after = small.subarray(start, start + BLOCK);
        // Where the shorter version ends inside a block, the rest is still the original's.
        const mixed = Buffer.concat([after, before.subarray(after.length)]);
        if (![before, after, mixed].some((b) => b.subarray(0, part.length).equals(part))) return false;
      }
    }
    return true;
  } finally {
    for (const f of files) await f.close();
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
