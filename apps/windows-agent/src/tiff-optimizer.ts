/**
 * Finds the .tif/.tiff files on the NAS and how each is compressed. Read only: the
 * Bridge Agent compresses them, on the main file server (#2543).
 */

import sharp from "sharp";
import path from "node:path";
import { stat, readdir, lstat, open } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { logger } from "./common/logger.js";
import { config } from "./config";
import { shouldSkipFolder, shouldSkipPath } from "@popdam/path-filters";

// Print files can carry any number of spot-colour channels. The library refuses more
// than five unless told otherwise (#2036).
const ANY_CHANNELS = { limitInputChannels: false } as const;

// The library's cache keeps files open, and Windows cannot replace an open file, which would block the sync.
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

// ── Constants ───────────────────────────────────────────────────

const TIFF_EXTENSIONS = new Set([".tif", ".tiff"]);

const execFileAsync = promisify(execFile);

// ── ImageMagick discovery ───────────────────────────────────────

function findImageMagick(): string | null {
  if (config.imagemagickPath) return config.imagemagickPath;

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
