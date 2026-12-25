/**
 * TIFF Optimizer for the Windows Render Agent.
 *
 * Responsibilities:
 *   - Scan NAS for .tif/.tiff files and detect compression type
 *   - Compress uncompressed TIFFs with ZIP (deflate), without decoding colours (tiff-lossless.ts)
 *   - Bulletproof timestamp preservation (mtime + CreationTime) with strict rollback
 *
 * Timestamp Preservation Rules (per PROJECT_BIBLE §7, WORKER_LOGIC §9):
 *   1. Capture atime, mtime, and Windows CreationTime before touching the file
 *   2. After write, restore all timestamps with bounded retries
 *   3. Verify restoration against originals within configurable tolerance
 *   4. If any verification fails: rollback file swap and report failure
 *   5. NEVER return success if timestamp restoration is unverified
 */

import { swapInCompressed, SwapRollbackError, type RenameFn } from "./tiff-swap";
export { swapInCompressed } from "./tiff-swap";
import { recompressTiff, TiffUnsupportedError, verifyTiffLossless } from "./tiff-lossless";
import sharp from "sharp";
import path from "node:path";
import { stat, rename, unlink, readdir, lstat, open } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { logger } from "./common/logger.js";
import {
  captureTimestamps,
  restoreTimestamps,
  TIMESTAMP_ERROR,
  type CapturedTimestamps,
  type TimestampRestoreResult,
  type TimestampErrorCode,
} from "./tiff-timestamps";
import { shouldSkipFolder, shouldSkipPath } from "@popdam/path-filters";

export { setTimestampConfig, getTimestampConfig, DEFAULT_TIMESTAMP_CONFIG } from "./tiff-timestamps";

// Print files can carry any number of spot-colour channels. The library refuses more
// than five unless told otherwise, which would stop their compression (#2036).
const ANY_CHANNELS = { limitInputChannels: false } as const;

// The library's cache keeps files open, and Windows cannot replace or delete an open file (#2318).
sharp.cache(false);

// ── Result types ────────────────────────────────────────────────

export interface TiffScanResult {
  relative_path: string;
  filename: string;
  file_size: number;
  file_modified_at: string;
  file_created_at: string | null;
  compression_type: string;
}

export interface TiffJobResult {
  success: boolean;
  new_file_size?: number;
  new_filename?: string;
  new_file_modified_at?: string;
  new_file_created_at?: string;
  original_backed_up?: boolean;
  original_deleted?: boolean;
  error?: string;
  error_code?: TimestampErrorCode | string;
  /** Extended timestamp audit fields */
  timestamp_restore_status?: "verified" | "failed" | "skipped";
  creation_time_restored?: boolean;
  mtime_restored?: boolean;
  verification_details?: TimestampRestoreResult["verification_details"];
}

// ── Constants ───────────────────────────────────────────────────

const TIFF_EXTENSIONS = new Set([".tif", ".tiff"]);

const execFileAsync = promisify(execFile);

// ── ImageMagick discovery ───────────────────────────────────────

function findImageMagick(): string | null {
  if (process.env.IM_PATH) return process.env.IM_PATH;

  const candidates = [
    "C:\\Program Files\\ImageMagick-7.1.2-Q16-HDRI\\magick.exe",
    "C:\\Program Files\\ImageMagick-7.1.1-Q16-HDRI\\magick.exe",
    "C:\\Program Files\\ImageMagick-7.1.0-Q16-HDRI\\magick.exe",
    "C:\\Program Files\\ImageMagick-7.1.0-Q16\\magick.exe",
  ];

  for (const c of candidates) {
    if (existsSync(c)) return c;
  }

  try {
    execFileSync("magick", ["--version"], { timeout: 5000 });
    return "magick";
  } catch {
    return null;
  }
}

const IM_EXE = findImageMagick();

// ── TIFF Tag 259 binary parser ──────────────────────────────────

const COMPRESSION_TAG = 259;

const COMPRESSION_MAP: Record<number, string> = {
  1: "none",
  5: "lzw",
  7: "jpeg",
  8: "zip",
  32946: "zip",
  32773: "packbits",
  4: "ccittfax4",
  3: "ccittfax3",
  6: "jpeg-old",
  34712: "jp2k",
  50000: "zstd",
};

async function readTiffCompressionTag(filePath: string): Promise<string> {
  const fh = await open(filePath, "r");
  try {
    const buf = Buffer.alloc(65536);
    const { bytesRead } = await fh.read(buf, 0, 65536, 0);
    if (bytesRead < 8) return "unknown";

    const bo = buf.toString("ascii", 0, 2);
    const le = bo === "II";
    if (bo !== "II" && bo !== "MM") return "unknown";

    const r16 = le ? (o: number) => buf.readUInt16LE(o) : (o: number) => buf.readUInt16BE(o);
    const r32 = le ? (o: number) => buf.readUInt32LE(o) : (o: number) => buf.readUInt32BE(o);

    const version = r16(2);
    if (version === 43) return "unknown"; // BigTIFF
    if (version !== 42) return "unknown";

    const ifdOffset = r32(4);
    if (ifdOffset === 0 || ifdOffset + 2 > bytesRead) return "unknown";

    const entryCount = r16(ifdOffset);
    const entriesStart = ifdOffset + 2;

    for (let i = 0; i < entryCount; i++) {
      const entryOff = entriesStart + i * 12;
      if (entryOff + 12 > bytesRead) break;

      const tag = r16(entryOff);
      if (tag !== COMPRESSION_TAG) continue;

      const type = r16(entryOff + 2);
      let value: number;
      if (type === 3) {
        value = r16(entryOff + 8);
      } else {
        value = r32(entryOff + 8);
      }

      return COMPRESSION_MAP[value] ?? `other:${value}`;
    }

    return "unknown";
  } finally {
    await fh.close();
  }
}

// ── Rate-limited unknown logging ────────────────────────────────

let unknownLogCount = 0;
const MAX_UNKNOWN_LOGS = 5;

function logUnknownCompression(filePath: string, context: string) {
  if (unknownLogCount < MAX_UNKNOWN_LOGS) {
    unknownLogCount++;
    logger.warn(`TIFF compression unknown after all methods (${unknownLogCount}/${MAX_UNKNOWN_LOGS})`, {
      filePath, context,
    });
  }
}

// ── Compression detection ───────────────────────────────────────

function normalizeCompression(raw: string | undefined): string {
  if (!raw) return "unknown";
  const lower = raw.toLowerCase();
  if (lower === "none" || lower === "uncompressed") return "none";
  if (lower === "deflate" || lower === "zip") return "zip";
  return lower;
}

async function detectCompressionViaImageMagick(filePath: string): Promise<string | null> {
  if (!IM_EXE) return null;
  try {
    const { stdout } = await execFileAsync(IM_EXE, ["identify", "-format", "%[compression]", `${filePath}[0]`], {
      timeout: 15000,
    });
    const compression = normalizeCompression((stdout ?? "").toString().trim());
    return compression === "unknown" ? null : compression;
  } catch (e) {
    logger.debug("ImageMagick TIFF compression read failed", { filePath, error: (e as Error).message });
    return null;
  }
}

export async function detectTiffCompression(filePath: string): Promise<string> {
  try {
    const tagResult = await readTiffCompressionTag(filePath);
    if (tagResult !== "unknown") return tagResult;
  } catch (e) {
    logger.debug("TIFF tag 259 read failed", { filePath, error: (e as Error).message });
  }

  const imResult = await detectCompressionViaImageMagick(filePath);
  if (imResult) return imResult;

  try {
    const meta = await sharp(filePath, ANY_CHANNELS).metadata();
    const sharpResult = normalizeCompression(meta.compression);
    if (sharpResult !== "unknown") return sharpResult;
  } catch (e) {
    logger.debug("Sharp TIFF metadata failed", { filePath, error: (e as Error).message });
  }

  logUnknownCompression(filePath, "tag259+IM+sharp all failed");
  return "unknown";
}

// ── Filesystem scanner for TIFFs ────────────────────────────────

export async function* scanTiffFiles(
  rootPath: string,
  mountRoot: string,
  callbacks?: {
    shouldAbort?: () => boolean;
    onProgress?: (dir: string) => void;
  }
): AsyncGenerator<TiffScanResult> {
  yield* walkDir(rootPath, mountRoot, callbacks);
}

async function* walkDir(
  dirPath: string,
  mountRoot: string,
  callbacks?: {
    shouldAbort?: () => boolean;
    onProgress?: (dir: string) => void;
  }
): AsyncGenerator<TiffScanResult> {
  if (callbacks?.shouldAbort?.()) return;

  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
    callbacks?.onProgress?.(dirPath);
  } catch (e) {
    logger.warn("Cannot read directory for TIFF scan", { dirPath, error: (e as Error).message });
    return;
  }

  for (const entry of entries) {
    if (callbacks?.shouldAbort?.()) return;

    const fullPath = path.join(dirPath, entry.name);

    try {
      const ls = await lstat(fullPath);
      if (ls.isSymbolicLink()) continue;
    } catch { continue; }

    if (entry.isDirectory()) {
      if (shouldSkipFolder(entry.name)) continue;
      yield* walkDir(fullPath, mountRoot, callbacks);
      continue;
    }

    if (!entry.isFile()) continue;

    const ext = path.extname(entry.name).toLowerCase();
    if (!TIFF_EXTENSIONS.has(ext)) continue;

    try {
      const s = await stat(fullPath);

      let relPath = path.relative(mountRoot, fullPath);
      relPath = relPath.split("\\").join("/");
      if (relPath.startsWith("/")) relPath = relPath.slice(1);

      const compression = await detectTiffCompression(fullPath);

      yield {
        relative_path: relPath,
        filename: entry.name,
        file_size: s.size,
        file_modified_at: s.mtime.toISOString(),
        file_created_at: s.birthtime?.getFullYear() > 1970 ? s.birthtime.toISOString() : null,
        compression_type: compression,
      };
    } catch (e) {
      logger.warn("Failed to stat TIFF", { fullPath, error: (e as Error).message });
    }
  }
}

// ── TIFF Compression ────────────────────────────────────────────

/**
 * Compress a TIFF with ZIP (deflate).
 *
 * Timestamp guarantees:
 *   - Captures mtime + atime + Windows CreationTime BEFORE any file operation
 *   - Restores ALL timestamps after file swap with bounded retries
 *   - Verifies restoration within configurable tolerance
 *   - On ANY verification failure: rolls back to original file and returns failure
 *   - NEVER returns success unless timestamps are verified
 */
export async function compressTiff(
  filePath: string,
  mode: "test" | "process",
  originalModifiedAt: Date,
  originalCreatedAt: Date | null,
  jobId?: string,
  renameFn: RenameFn = rename,
): Promise<TiffJobResult> {
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath);
  const base = path.basename(filePath, ext);
  const tempPath = path.join(dir, `${base}_popdam_temp${ext}`);

  // ── Step 1: Capture all timestamps from disk ──
  let captured: CapturedTimestamps;
  try {
    captured = await captureTimestamps(filePath, jobId);
  } catch (e) {
    return {
      success: false,
      error: `Timestamp capture failed: ${(e as Error).message}`,
      error_code: TIMESTAMP_ERROR.CAPTURE_FAILED,
      timestamp_restore_status: "skipped",
      mtime_restored: false,
      creation_time_restored: false,
    };
  }

  // Use DB-provided mtime as authoritative target (per PROJECT_BIBLE §7)
  const targetTimestamps: CapturedTimestamps = {
    atime: captured.atime,
    mtime: originalModifiedAt,
    creationTime: originalCreatedAt ?? captured.creationTime,
    creationTimeSource: captured.creationTimeSource,
  };

  const leftUnchanged = (reason: string): TiffJobResult => ({
    success: false,
    error: `Left unchanged: ${reason}`,
    timestamp_restore_status: "skipped",
    mtime_restored: false,
    creation_time_restored: false,
  });

  // ── Step 2: Compress the TIFF ──
  try {
    const before = await stat(filePath);
    // A temp file left by an interrupted run is only ever our own copy.
    await unlink(tempPath).catch(() => {});
    try {
      await recompressTiff(filePath, tempPath);
    } catch (e) {
      if (!(e instanceof TiffUnsupportedError)) throw e;
      await unlink(tempPath).catch(() => {});
      logger.info("TIFF left unchanged", { filePath, jobId, reason: e.message });
      return leftUnchanged(e.message);
    }

    // Never swap in a result that is not the same picture, byte for byte (#2318),
    // and that an ordinary image library cannot open with every page (#1077).
    let check = await verifyTiffLossless(filePath, tempPath);
    if (check.ok) check = await verifyTiffPagesPreserved(filePath, tempPath);
    if (!check.ok) {
      await unlink(tempPath).catch(() => {});
      logger.error("Compressed TIFF does not match the original — original kept", { filePath, jobId, reason: check.reason });
      return leftUnchanged(`the compressed copy did not match the original (${check.reason})`);
    }

    const now = await stat(filePath);
    if (now.size !== before.size || now.mtimeMs !== before.mtimeMs) {
      await unlink(tempPath).catch(() => {});
      return leftUnchanged("someone saved the file while it was being compressed. Try again");
    }

    const newStat = await stat(tempPath);
    const newSize = newStat.size;
    const origSize = now.size;

    // ── Step 3: File swap + timestamp restore ──
    if (mode === "test") {
      return await handleTestMode(filePath, tempPath, dir, base, ext, targetTimestamps, newSize, jobId);
    } else {
      return await handleProcessMode(filePath, tempPath, targetTimestamps, newSize, origSize, jobId, renameFn);
    }
  } catch (e) {
    await unlink(tempPath).catch(() => {});
    return {
      success: false,
      error: (e as Error).message,
      error_code: e instanceof SwapRollbackError ? TIMESTAMP_ERROR.ROLLBACK_FAILED : undefined,
      timestamp_restore_status: "skipped",
      mtime_restored: false,
      creation_time_restored: false,
    };
  }
}

/**
 * Second opinion on a compressed TIFF from an ordinary image library: it opens,
 * and every page has the same description and the same statistics per stored
 * channel. The exact comparison of the stored bytes is verifyTiffLossless; this
 * one never converts to RGB and does not hold whole images in memory.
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
      const channels = async (file: string) => (await read(file, page).stats()).channels;
      const [a, b] = [await channels(originalPath), await channels(compressedPath)];
      // Positions of the extremes vary between runs, and sums of decimal samples in the last digits.
      const near = (x: number, y: number) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x));
      const same = a.length === b.length && a.every((c, i) =>
        c.min === b[i].min && c.max === b[i].max && near(c.sum, b[i].sum) && near(c.squaresSum, b[i].squaresSum));
      if (!same) {
        return { ok: false, reason: `page ${page + 1} pixel content differs`, originalPages, compressedPages };
      }
    }
    return { ok: true, originalPages, compressedPages };
  } catch (e) {
    return { ok: false, reason: `verification error: ${(e as Error).message}` };
  }
}

// ── Test mode: keep _big backup, strict timestamp verification ──

async function handleTestMode(
  filePath: string,
  tempPath: string,
  dir: string,
  base: string,
  ext: string,
  timestamps: CapturedTimestamps,
  newSize: number,
  jobId?: string,
): Promise<TiffJobResult> {
  const bigPath = path.join(dir, `${base}_big${ext}`);

  await swapInCompressed(filePath, bigPath, tempPath);

  // Restore timestamps on BOTH files
  const compressedRestore = await restoreTimestamps(filePath, timestamps, jobId);
  const backupRestore = await restoreTimestamps(bigPath, timestamps, jobId);

  if (!compressedRestore.success) {
    // Rollback: restore original file
    logger.error("Test mode: timestamp restore failed on compressed file — rolling back", {
      jobId, filePath, error_code: compressedRestore.error_code,
    });
    const restored = await atomicRollback(filePath, bigPath, jobId);
    return {
      success: false,
      error: restored ? `Test mode timestamp restore failed: ${compressedRestore.error_message}`
        : `Timestamp restore and rollback failed; original is at ${bigPath}`,
      error_code: restored ? compressedRestore.error_code : TIMESTAMP_ERROR.ROLLBACK_FAILED,
      timestamp_restore_status: "failed",
      mtime_restored: compressedRestore.mtime_restored,
      creation_time_restored: compressedRestore.creation_time_restored,
      verification_details: compressedRestore.verification_details,
    };
  }

  if (!backupRestore.success) {
    logger.warn("Test mode: timestamp restore failed on backup file (non-fatal for result)", {
      jobId, bigPath, error_code: backupRestore.error_code,
    });
  }

  // Re-read actual on-disk timestamps for the compressed file
  let actualMtime = timestamps.mtime.toISOString();
  let actualCreated = timestamps.creationTime?.toISOString() ?? undefined;
  try {
    const postRestore = await captureTimestamps(filePath, jobId);
    actualMtime = postRestore.mtime.toISOString();
    actualCreated = postRestore.creationTime?.toISOString() ?? undefined;
  } catch (e) {
    logger.warn("Failed to re-read post-restore timestamps, reporting intended values", {
      jobId, error: (e as Error).message,
    });
  }

  return {
    success: true,
    new_file_size: newSize,
    new_filename: path.basename(filePath),
    new_file_modified_at: actualMtime,
    new_file_created_at: actualCreated,
    original_backed_up: true,
    original_deleted: false,
    timestamp_restore_status: "verified",
    mtime_restored: compressedRestore.mtime_restored,
    creation_time_restored: compressedRestore.creation_time_restored,
    verification_details: compressedRestore.verification_details,
  };
}

// ── Process mode: atomic swap with strict rollback ──────────────

async function handleProcessMode(
  filePath: string,
  tempPath: string,
  timestamps: CapturedTimestamps,
  newSize: number,
  origSize: number,
  jobId?: string,
  renameFn: RenameFn = rename,
): Promise<TiffJobResult> {
  // Skip if compressed file isn't smaller
  if (newSize >= origSize) {
    await unlink(tempPath).catch(() => {});
    return {
      success: true,
      new_file_size: origSize,
      new_filename: path.basename(filePath),
      new_file_modified_at: timestamps.mtime.toISOString(),
      new_file_created_at: timestamps.creationTime?.toISOString() ?? undefined,
      original_backed_up: false,
      original_deleted: false,
      error: "Compressed file not smaller than original — skipped",
      timestamp_restore_status: "skipped",
      mtime_restored: false,
      creation_time_restored: false,
    };
  }

  const backupPath = filePath + ".popdam_backup";

  // Create backup + swap in compressed file; a failed swap restores the
  // original at its expected path before rethrowing (#1086).
  await swapInCompressed(filePath, backupPath, tempPath, renameFn);

  // Restore timestamps with strict verification
  const restoreResult = await restoreTimestamps(filePath, timestamps, jobId);

  if (!restoreResult.success) {
    // CRITICAL: Rollback — put original back
    logger.error("Process mode: timestamp restore FAILED — initiating rollback", {
      jobId, filePath,
      error_code: restoreResult.error_code,
      error_message: restoreResult.error_message,
    });

    const rollbackOk = await atomicRollback(filePath, backupPath, jobId);
    if (!rollbackOk) {
      return {
        success: false,
        error: `Timestamp restore failed AND rollback failed — MANUAL INTERVENTION REQUIRED. ${restoreResult.error_message}`,
        error_code: TIMESTAMP_ERROR.ROLLBACK_FAILED,
        timestamp_restore_status: "failed",
        mtime_restored: restoreResult.mtime_restored,
        creation_time_restored: restoreResult.creation_time_restored,
        verification_details: restoreResult.verification_details,
      };
    }

    return {
      success: false,
      error: `Timestamp restore failed, rolled back to original: ${restoreResult.error_message}`,
      error_code: restoreResult.error_code,
      timestamp_restore_status: "failed",
      mtime_restored: restoreResult.mtime_restored,
      creation_time_restored: restoreResult.creation_time_restored,
      verification_details: restoreResult.verification_details,
    };
  }

  // The original may only go once the installed file is proven against it (#2318).
  const installed = await verifyTiffLossless(backupPath, filePath);
  if (!installed.ok) {
    logger.error("Installed TIFF does not match the original — rolling back", { jobId, filePath, reason: installed.reason });
    const restored = await atomicRollback(filePath, backupPath, jobId);
    return {
      success: false,
      error: restored
        ? `Left unchanged: the installed file did not match the original (${installed.reason})`
        : `The installed file did not match the original (${installed.reason}) and it could not be put back; original is at ${backupPath}`,
      error_code: restored ? undefined : TIMESTAMP_ERROR.ROLLBACK_FAILED,
      timestamp_restore_status: "skipped",
      mtime_restored: false,
      creation_time_restored: false,
    };
  }

  const backupDeleted = await unlink(backupPath).then(() => true, (e) => {
    logger.warn("Failed to delete backup after successful compression", {
      jobId, backupPath, error: (e as Error).message,
    });
    return false;
  });

  logger.info("TIFF compression + timestamp restore verified", {
    jobId, filePath,
    origSize, newSize,
    savings: `${((1 - newSize / origSize) * 100).toFixed(1)}%`,
    mtime_restored: restoreResult.mtime_restored,
    creation_time_restored: restoreResult.creation_time_restored,
  });

  // Re-read actual on-disk timestamps to report what's truly there
  // (not just the intended values — in case tolerance allowed minor drift)
  let actualMtime = timestamps.mtime.toISOString();
  let actualCreated = timestamps.creationTime?.toISOString() ?? undefined;
  try {
    const postRestore = await captureTimestamps(filePath, jobId);
    actualMtime = postRestore.mtime.toISOString();
    actualCreated = postRestore.creationTime?.toISOString() ?? undefined;
  } catch (e) {
    logger.warn("Failed to re-read post-restore timestamps, reporting intended values", {
      jobId, error: (e as Error).message,
    });
  }

  return {
    success: true,
    new_file_size: newSize,
    new_filename: path.basename(filePath),
    new_file_modified_at: actualMtime,
    new_file_created_at: actualCreated,
    original_backed_up: !backupDeleted,
    original_deleted: backupDeleted,
    timestamp_restore_status: "verified",
    mtime_restored: restoreResult.mtime_restored,
    creation_time_restored: restoreResult.creation_time_restored,
    verification_details: restoreResult.verification_details,
  };
}

// ── Rollback helpers ────────────────────────────────────────────

/** Rollback for process mode: put backup back as original */
async function atomicRollback(
  currentPath: string,
  backupPath: string,
  jobId?: string,
): Promise<boolean> {
  try {
    // Restore backup as original
    await rename(backupPath, currentPath);
    // Verify original is back
    await stat(currentPath);
    logger.info("Rollback successful — original file restored", { jobId, currentPath });
    return true;
  } catch (e) {
    logger.error("ROLLBACK FAILED — manual intervention required", {
      jobId, currentPath, backupPath, error: (e as Error).message,
    });
    return false;
  }
}

// ── Delete the _big backup ──────────────────────────────────────

export async function deleteOriginalBackup(filePath: string): Promise<{ success: boolean; error?: string }> {
  const dir = path.dirname(filePath);
  const ext = path.extname(filePath);
  const base = path.basename(filePath, ext);
  const bigPath = path.join(dir, `${base}_big${ext}`);

  try {
    await unlink(bigPath);
    return { success: true };
  } catch (e) {
    return { success: false, error: `Cannot delete backup: ${(e as Error).message}` };
  }
}
