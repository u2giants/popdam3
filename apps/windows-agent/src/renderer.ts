/**
 * Multi-strategy renderer for the Windows Render Agent.
 *
 * Fallback chain for AI files:
 *   1. Sharp        — fast, handles PDF-compat .ai
 *   2. Ghostscript  — complex .ai that Sharp can't read
 *   3. Poppler      — alternative PDF engine (pdftoppm), handles GS edge-cases
 *   4. Inkscape     — independent engine (no PDF dependency), handles Adobe-specific .ai
 *   5. Sibling image — any .jpg/.png in same folder with matching name
 *   6. Original embedded XMP JPEG — bounded metadata, blank/notice checked
 *
 * Fallback chain for EPS files:
 *   1. Ghostscript  — primary; handles EPS natively (same CLI as AI/PDF)
 *   2. Inkscape     — secondary; can render EPS
 *   3. Sibling image — any .jpg/.png in same folder with matching name
 *   (Sharp/libvips can't decode raw PostScript; Poppler is PDF-only.
 *    The AI compat pre-check is skipped because all EPS start with %!PS-Adobe-
 *    which would falsely flag them as having no PDF compat.)
 *
 * Fallback chain for PSD files:
 *   1. Sharp        — fast, handles most .psd
 *   2. ImageMagick  — 16-bit, smart objects, complex layers; if it cannot decode a
 *                     CMYK PSD, psd-tools (PSD_TOOLS_PYTHON, optional) decodes it
 *   3. Sibling image — any .jpg/.png in same folder with matching name
 *
 * Inkscape is NOT used for PSD (it doesn't read PSD natively).
 * ImageMagick is NOT used for AI (it delegates to Ghostscript internally,
 * so it would fail on the same files GS already failed on).
 * Poppler is NOT used for PSD (it is a PDF engine only).
 */

import sharp, { type Sharp, type SharpOptions } from "sharp";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readdir, open, copyFile } from "node:fs/promises";
import { readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { logger } from "./common/logger.js";
import { readFileWithinLimit } from "./common/bounded-read.js";
import { isPenPathExport, penPathExportToSvg } from "./pen-path-export.js";
import { isCompatAlertBuffer, createCompatAuditWorker } from "./compat-audit";
import { compositePsdWithPsdTools, isPsdDecodeFailure, psdToolsPython } from "./psd-tools-fallback";
import { longPath as withLongPathPrefix } from "./smb-resolve";
import { pickSiblingPdf } from "./sibling-match";
import { renderEmbeddedAiPreview, renderEmbeddedPsdPreview } from "./embedded-ai-preview";

// On Windows, paths longer than MAX_PATH (260) fail silently with Win32 APIs.
// Prefixing with \\?\ enables extended-length paths in Node fs and Sharp (libvips).
// Shell tools (GS, IM, Inkscape) don't support this prefix — they get the short temp copy instead.

export type CompatWorker = Awaited<ReturnType<typeof createCompatAuditWorker>>;

const execFileAsync = promisify(execFile);

const THUMB_MAX_DIM = 800;
const PDF_HIRES_DIM = 1500;

export interface RenderResult {
  buffer: Buffer;
  width: number;
  height: number;
  /** Larger rendition (longest edge up to PDF_HIRES_DIM) for AI tagging
   *  (assets.hires_url, popdam3#1272); absent when the source is no bigger
   *  than the thumbnail. */
  hiresBuffer?: Buffer;
}

/**
 * Decode once: render the hi-res copy, then derive the 800px thumbnail from it.
 */
async function encodeRenditions(img: Sharp): Promise<RenderResult> {
  const hires = await img
    .resize(PDF_HIRES_DIM, PDF_HIRES_DIM, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 }).toBuffer({ resolveWithObject: true });
  const thumb = await sharp(hires.data)
    .resize(THUMB_MAX_DIM, THUMB_MAX_DIM, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 }).toBuffer({ resolveWithObject: true });
  const bigger = Math.max(hires.info.width, hires.info.height) > Math.max(thumb.info.width, thumb.info.height);
  return { buffer: thumb.data, width: thumb.info.width, height: thumb.info.height, hiresBuffer: bigger ? hires.data : undefined };
}

export interface PdfRenderResult extends RenderResult {
  hiresPage1Buffer: Buffer;
  hiresPage2Buffer?: Buffer;
  hiresPage2Width?: number;
  hiresPage2Height?: number;
}

// ── Ghostscript path discovery ──────────────────────────────────

function findGhostscript(): string {
  if (process.env.GS_PATH) return process.env.GS_PATH;

  const gsRoot = "C:\\Program Files\\gs";
  try {
    const versions = readdirSync(gsRoot)
      .filter((d: string) => d.startsWith("gs"))
      .sort()
      .reverse(); // newest first
    for (const v of versions) {
      const candidate = `${gsRoot}\\${v}\\bin\\gswin64c.exe`;
      if (existsSync(candidate)) {
        logger.info("Found Ghostscript", { path: candidate });
        return candidate;
      }
    }
  } catch {
    /* gs directory not found — will try PATH */
  }

  logger.warn(
    "Ghostscript not found in Program Files\\gs, " +
    "falling back to PATH. Install from ghostscript.com " +
    "or set GS_PATH env var."
  );
  return "gswin64c"; // hope it's on PATH
}

const GS_EXE = findGhostscript();

// ── ImageMagick path discovery ──────────────────────────────────

function findImageMagick(): string | null {
  if (process.env.IM_PATH) return process.env.IM_PATH;

  // Dynamically scan Program Files for any ImageMagick-* installation
  const programFiles = "C:\\Program Files";
  try {
    const entries = readdirSync(programFiles)
      .filter((d: string) => d.startsWith("ImageMagick-"))
      .sort()
      .reverse(); // newest first
    for (const entry of entries) {
      const candidate = `${programFiles}\\${entry}\\magick.exe`;
      if (existsSync(candidate)) {
        logger.info("Found ImageMagick", { path: candidate });
        return candidate;
      }
    }
  } catch {
    /* Program Files not accessible */
  }

  // Fall back to PATH
  try {
    execFileSync("magick", ["--version"], { timeout: 5000 });
    logger.info("Found ImageMagick on PATH");
    return "magick";
  } catch {
    logger.warn(
      "ImageMagick not found. Install from imagemagick.org " +
      "or set IM_PATH env var. PSD fallback will be unavailable."
    );
    return null;
  }
}

const IM_EXE = findImageMagick();

// ── Inkscape path discovery ─────────────────────────────────────

function findInkscape(): string | null {
  if (process.env.INKSCAPE_PATH) return process.env.INKSCAPE_PATH;

  const candidates = [
    "C:\\Program Files\\Inkscape\\bin\\inkscape.exe",
    "C:\\Program Files\\Inkscape\\inkscape.exe",
    "C:\\Program Files (x86)\\Inkscape\\bin\\inkscape.exe",
  ];

  for (const c of candidates) {
    if (existsSync(c)) {
      logger.info("Found Inkscape", { path: c });
      return c;
    }
  }

  try {
    execFileSync("inkscape", ["--version"], { timeout: 10000 });
    logger.info("Found Inkscape on PATH");
    return "inkscape";
  } catch {
    logger.warn(
      "Inkscape not found. Install from inkscape.org " +
      "or set INKSCAPE_PATH env var. AI fallback rendering will be limited."
    );
    return null;
  }
}

const INKSCAPE_EXE = findInkscape();

// ── Poppler path discovery ───────────────────────────────────────

function findPoppler(): string | null {
  // POPPLER_PATH may point to the pdftoppm binary directly, or to the bin/ directory
  if (process.env.POPPLER_PATH) {
    const p = process.env.POPPLER_PATH;
    const exe = p.toLowerCase().endsWith("pdftoppm.exe") ? p : path.join(p, "pdftoppm.exe");
    if (existsSync(exe)) {
      logger.info("Found Poppler (pdftoppm) via POPPLER_PATH", { path: exe });
      return exe;
    }
    logger.warn("POPPLER_PATH set but pdftoppm.exe not found there", { POPPLER_PATH: p });
  }

  // Scan common Windows install locations
  const candidates: string[] = [];

  // Extracted release zips from github.com/oschwartz10612/poppler-windows
  const programFiles = "C:\\Program Files";
  const localAppData = process.env.LOCALAPPDATA || "";
  const programData = process.env.ProgramData || "C:\\ProgramData";
  const userProfile = process.env.USERPROFILE || "";

  try {
    for (const root of [programFiles, "C:\\poppler", "C:\\tools\\poppler"]) {
      try {
        readdirSync(root)
          .filter((d) => d.toLowerCase().startsWith("poppler"))
          .sort().reverse()
          .forEach((d) => candidates.push(path.join(root, d, "Library", "bin", "pdftoppm.exe")));
      } catch { /* not found */ }
    }
  } catch { /* ignore */ }

  // Conda environments
  for (const base of [
    path.join(programData, "miniconda3", "Library", "bin"),
    path.join(programData, "anaconda3", "Library", "bin"),
    path.join(localAppData, "miniconda3", "Library", "bin"),
    path.join(localAppData, "anaconda3", "Library", "bin"),
    path.join(userProfile, "miniconda3", "Library", "bin"),
    path.join(userProfile, "anaconda3", "Library", "bin"),
  ]) {
    candidates.push(path.join(base, "pdftoppm.exe"));
  }

  for (const c of candidates) {
    if (existsSync(c)) {
      logger.info("Found Poppler (pdftoppm)", { path: c });
      return c;
    }
  }

  // Fall back to PATH
  try {
    execFileSync("pdftoppm", ["-v"], { timeout: 5000 });
    logger.info("Found Poppler (pdftoppm) on PATH");
    return "pdftoppm";
  } catch {
    logger.warn(
      "Poppler not found. Download from github.com/oschwartz10612/poppler-windows " +
      "or install via `choco install poppler`. AI fallback rendering will skip Poppler."
    );
    return null;
  }
}

const POPPLER_EXE = findPoppler();

// ── AI PDF-compat pre-check ─────────────────────────────────────

// Load mupdf at runtime only (optional native dep — see pdf-backfill.ts).
const dynamicImport = new Function("m", "return import(m)") as (m: string) => Promise<any>;

/**
 * Detect AI files saved without PDF compatibility.
 *
 * When saved without the "PDF compatibility" option, the embedded PDF contains only
 * a /CompatibilityAlert form XObject. Ghostscript, Sharp, and Poppler all "succeed"
 * but render the warning notice rather than actual artwork.
 *
 * Returns true if PDF-based rendering should be skipped.
 * Inkscape (which reads the native AI/SVG format) is still worth trying.
 */
async function isAiWithoutPdfCompat(filePath: string): Promise<boolean> {
  const READ_SIZE = 65536; // 64 KB — enough for DSC comments and PDF structure markers
  const fh = await open(withLongPathPrefix(filePath), "r");
  let head: string;
  try {
    const buf = Buffer.alloc(READ_SIZE);
    const { bytesRead } = await fh.read(buf, 0, READ_SIZE, 0);
    head = buf.subarray(0, bytesRead).toString("latin1");
  } finally {
    await fh.close();
  }

  // Native PostScript AI has no embedded PDF, but Ghostscript can render its
  // artwork directly. It is not the PDF CompatibilityAlert notice below.
  if (head.startsWith("%!PS-Adobe-")) {
    return false;
  }

  // Modern format: PDF-wrapped. Do NOT byte-search for "/CompatibilityAlert" — it is
  // defined in the resource dictionary of EVERY modern .ai PDF (including fully
  // compatible artwork), so it flags essentially all files. Instead extract page-0
  // text with mupdf and confirm the page paints no real artwork.
  // mupdf is an optional dep here (see pdf-backfill.ts),
  // so if it is unavailable we fall back to attempting PDF-based rendering.
  try {
    const mupdf: any = await dynamicImport("mupdf").catch(() => null);
    if (!mupdf) return false;

    // Bounded read (#232): a sentinel is a tiny text-only placeholder; anything
    // over the in-memory cap is real artwork, so never buffer it whole.
    const fileBuffer = await readFileWithinLimit(withLongPathPrefix(filePath), 16 * 1024 * 1024);
    if (!fileBuffer) return false;
    const doc = mupdf.Document.openDocument(fileBuffer, "application/pdf");
    try {
      if (doc.countPages() === 0) return false;
      const page = doc.loadPage(0);
      try {
        let text: string;
        const structuredText = page.toStructuredText("preserve-whitespace");
        try {
          text = structuredText.asText();
        } finally {
          structuredText.destroy?.();
        }
        if (!text.includes("saved without PDF Content")) return false;

        // Marker present — probe draw ops to tell a text-only placeholder apart from
        // real artwork that merely carries the CompatibilityAlert text.
        let imageOps = 0;
        let pathOps = 0;
        const probe = new mupdf.Device({
          fillImage() { imageOps++; },
          fillImageMask() { imageOps++; },
          fillShade() { imageOps++; },
          fillPath() { pathOps++; },
          strokePath() { pathOps++; },
        });
        try {
          page.run(probe, mupdf.Matrix.identity);
        } finally {
          probe.destroy?.();
        }
        return imageOps === 0 && pathOps <= 3;
      } finally {
        page.destroy?.();
      }
    } finally {
      doc.destroy?.();
    }
  } catch {
    return false;
  }
}

// ── Step 1: Sharp ───────────────────────────────────────────────

async function renderWithSharp(
  filePath: string,
  fileType: "ai" | "psd",
): Promise<RenderResult> {
  const options: SharpOptions = fileType === "ai"
    ? { density: 150 }
    : { pages: -1 }; // -1 = composite all PSD layers

  const img = sharp(filePath, { ...options, limitInputPixels: false })
    .flatten({ background: "#ffffff" });

  return await encodeRenditions(img);
}

// Native PostScript AI may place its artwork outside the default Letter page.
// Read only its declared bounds and fit that page to thumbnail resolution.
async function nativePostscriptPage(filePath: string): Promise<{ dpi: number; setup: string } | null> {
  const fh = await open(withLongPathPrefix(filePath), "r");
  let header: string;
  try {
    const bytes = Buffer.alloc(64 * 1024);
    const { bytesRead } = await fh.read(bytes, 0, bytes.length, 0);
    header = bytes.subarray(0, bytesRead).toString("latin1");
  } finally {
    await fh.close();
  }
  if (!header.startsWith("%!PS-Adobe-")) return null;
  const number = "([-+]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+))";
  const bounds = (name: string) => header.match(new RegExp(`^%%${name}:\\s*${number}\\s+${number}\\s+${number}\\s+${number}\\s*$`, "m"));
  const match = bounds("HiResBoundingBox") ?? bounds("BoundingBox");
  if (!match) return null;
  const [x0, y0, x1, y1] = match.slice(1).map(Number);
  const width = x1 - x0;
  const height = y1 - y0;
  if (![x0, y0, x1, y1, width, height].every(Number.isFinite) ||
      width <= 0 || height <= 0 || Math.max(...[x0, y0, x1, y1].map(Math.abs)) > 1_000_000) return null;
  return {
    dpi: Math.min(150, THUMB_MAX_DIM * 72 / Math.max(width, height)),
    setup: `<</PageSize [${width} ${height}]>> setpagedevice ${-x0} ${-y0} translate`,
  };
}

// ── Photoshop pen path export (.ai holding only die-cut outlines) ──

async function renderPenPathExport(filePath: string): Promise<RenderResult> {
  const buf = await readFileWithinLimit(withLongPathPrefix(filePath), 16 * 1024 * 1024);
  if (!buf) throw new Error("too large for a pen path export");
  const svg = penPathExportToSvg(buf.toString("latin1"));
  const size = /width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  const longest = size ? Math.max(+size[1], +size[2]) : PDF_HIRES_DIM;
  const density = Math.min(600, Math.max(72, 72 * PDF_HIRES_DIM / longest));
  return await encodeRenditions(sharp(Buffer.from(svg), { density }).flatten({ background: "#ffffff" }));
}

// ── Step 2a: Ghostscript ────────────────────────────────────────

async function renderWithGhostscript(
  filePath: string,
): Promise<RenderResult> {
  const tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-gs-"));
  const outPath = path.join(tmpDir, "thumb.png");

  try {
    const nativePage = await nativePostscriptPage(filePath);
    await execFileAsync(GS_EXE, [
      "-dNOPAUSE", "-dBATCH", "-dSAFER",
      "-sDEVICE=png16m",
      `-r${nativePage?.dpi ?? 150}`,
      "-dFirstPage=1", "-dLastPage=1",
      "-dMaxBitmap=500000000",
      `-sOutputFile=${outPath}`,
      ...(nativePage ? ["-c", nativePage.setup, "-f"] : []),
      filePath,
    ], { timeout: 60_000 });

    return await encodeRenditions(sharp(outPath, { limitInputPixels: false })
      .flatten({ background: "#ffffff" }));
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Step 2b: Inkscape (AI only — independent engine, no GS dependency) ──

async function renderWithInkscape(
  filePath: string,
): Promise<RenderResult> {
  if (!INKSCAPE_EXE) throw new Error("Inkscape not installed");

  const tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-ink-"));
  const outPath = path.join(tmpDir, "thumb.png");

  try {
    // Inkscape 1.x CLI: export to PNG
    // --export-area-drawing = crop to content (no whitespace)
    // --export-dpi=150 = matches our GS resolution
    await execFileAsync(INKSCAPE_EXE, [
      filePath,
      "--export-type=png",
      `--export-filename=${outPath}`,
      "--export-area-drawing",
      "--export-dpi=150",
    ], { timeout: 90_000 }); // Inkscape can be slow on first launch

    if (!existsSync(outPath)) {
      throw new Error("Inkscape produced no output");
    }

    return await encodeRenditions(sharp(outPath, { limitInputPixels: false })
      .flatten({ background: "#ffffff" }));
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Step 2c: Poppler/pdftoppm (AI only — alternative PDF engine) ─

async function renderWithPoppler(
  filePath: string,
): Promise<RenderResult> {
  if (!POPPLER_EXE) throw new Error("Poppler not installed");

  const tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-poppler-"));
  const outPrefix = path.join(tmpDir, "thumb");

  try {
    // pdftoppm renders the first page of the PDF stream embedded in the .ai file.
    // Output files are named <prefix>-<N>.jpg (zero-padded based on total pages).
    await execFileAsync(POPPLER_EXE, [
      "-r", "150",
      "-jpeg",
      "-jpegopt", "quality=85",
      "-f", "1",
      "-l", "1",
      filePath,
      outPrefix,
    ], { timeout: 60_000 });

    // Find the output file — naming varies (thumb-1.jpg or thumb-01.jpg, etc.)
    const files = (await readdir(tmpDir)).filter((f) => f.endsWith(".jpg") || f.endsWith(".jpeg"));
    if (files.length === 0) throw new Error("Poppler produced no output");

    const outFile = path.join(tmpDir, files[0]);

    return await encodeRenditions(sharp(outFile, { limitInputPixels: false })
      .flatten({ background: "#ffffff" }));
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Step 2d: ImageMagick (PSD) ──────────────────────────────────

async function renderWithImageMagick(
  filePath: string,
): Promise<RenderResult> {
  if (!IM_EXE) throw new Error("ImageMagick not installed");

  const tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-im-"));
  const outPath = path.join(tmpDir, "thumb.jpg");

  try {
    // Prefix with PSD: format specifier to prevent ImageMagick from misinterpreting
    // Windows drive letters (e.g. "y:") as format specifiers.
    // -colorspace sRGB converts CMYK/Lab PSDs to sRGB before compositing; no-op for sRGB files.
    const imInput = /^[A-Za-z]:/.test(filePath) ? `PSD:${filePath}[0]` : `${filePath}[0]`;
    let renderedPath = outPath;
    let usedFallback = false;
    try {
      await execFileAsync(IM_EXE, [
        imInput,
        "-colorspace", "sRGB",
        "-background", "white",
        "-flatten",
        "-resize", `${PDF_HIRES_DIM}x${PDF_HIRES_DIM}>`,
        "-quality", "85",
        outPath,
      ], { timeout: 120_000 }); // PSDs can be slow

      if (!existsSync(outPath)) {
        throw new Error("ImageMagick produced no output");
      }
    } catch (imErr) {
      // ImageMagick cannot decode some CMYK PSDs ("unable to decompress image").
      // psd-tools decodes them; used only when PSD_TOOLS_PYTHON is configured.
      const pyExe = psdToolsPython();
      const imMessage = (imErr as Error).message;
      if (!pyExe || !isPsdDecodeFailure(imMessage)) throw imErr;
      const pngPath = path.join(tmpDir, "thumb-psdtools.png");
      try {
        await compositePsdWithPsdTools(pyExe, filePath, pngPath);
      } catch (pyErr) {
        // Keep the ImageMagick error as the reported cause; add the fallback's failure to it.
        throw new Error(`${imMessage} | psd-tools: ${(pyErr as Error).message}`);
      }
      if (!existsSync(pngPath)) throw new Error("psd-tools produced no output");
      logger.info("PSD decoded with psd-tools fallback", { filePath });
      renderedPath = pngPath;
      usedFallback = true;
    }

    // ImageMagick caps at the hi-res size; both renditions are derived here.
    void usedFallback;
    return await encodeRenditions(sharp(renderedPath, { limitInputPixels: false }));
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── ImageMagick for native images (TIFF/JPEG/PNG fallback) ─────

async function renderWithImageMagickNative(filePath: string): Promise<RenderResult> {
  if (!IM_EXE) throw new Error("ImageMagick not installed");

  const tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-im-"));
  const outPath = path.join(tmpDir, "thumb.jpg");

  try {
    // -colorspace sRGB converts CMYK/Lab TIFFs and JPEGs to sRGB. No-op for sRGB files.
    await execFileAsync(IM_EXE, [
      filePath,
      "-colorspace", "sRGB",
      "-background", "white",
      "-flatten",
      "-resize", `${PDF_HIRES_DIM}x${PDF_HIRES_DIM}>`,
      "-quality", "85",
      outPath,
    ], { timeout: 120_000 });

    if (!existsSync(outPath)) {
      throw new Error("ImageMagick produced no output");
    }

    return await encodeRenditions(sharp(outPath, { limitInputPixels: false }));
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Step 3: Sibling image ───────────────────────────────────────

async function renderFromSibling(
  filePath: string,
): Promise<RenderResult> {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath, path.extname(filePath)).toLowerCase();
  const IMAGE_EXTS = [".jpg", ".jpeg", ".png"];

  let files: string[];
  try {
    files = await readdir(withLongPathPrefix(dir));
  } catch {
    throw new Error("cannot read directory");
  }

  // Prefer exact name match first
  for (const ext of IMAGE_EXTS) {
    const match = files.find(
      (f) => f.toLowerCase() === base + ext,
    );
    if (match) {
      const siblingPath = path.join(dir, match);
      logger.info("Using sibling image", { filePath, sibling: match });

      return await encodeRenditions(sharp(withLongPathPrefix(siblingPath)).flatten({ background: "#ffffff" }));
    }
  }

  // Then a similarly named PDF in the same folder (owner rule: .ai files that
  // cannot be thumbnailed use the matching PDF, e.g. the licensing sheet).
  const pdf = pickSiblingPdf(path.basename(filePath), files);
  if (pdf) {
    logger.info("Using sibling PDF", { filePath, sibling: pdf });
    const { buffer, width, height } = await renderPdf(path.join(dir, pdf));
    return { buffer, width, height };
  }

  throw new Error("no_sibling_image");
}

/**
 * Render a PDF file: 800px thumbnail + 1500px hi-res pages 1-2.
 * Primary engine: Ghostscript. Fallback: Poppler (pdftoppm).
 */
export async function renderPdf(filePath: string): Promise<PdfRenderResult> {
  const tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-pdf-"));

  try {
    // Windows MAX_PATH = 260. Copy to a short-path temp if needed so GS/Poppler can open the file.
    let effectivePath = filePath;
    if (filePath.length > 230) {
      const shortPath = path.join(tmpDir, `in${path.extname(filePath)}`);
      await copyFile(withLongPathPrefix(filePath), shortPath);
      logger.info("Long PDF path copied to temp", { length: filePath.length });
      effectivePath = shortPath;
    }

    let page1Path: string;
    let page2Path: string | null = null;

    try {
      // Render first 2 pages at 200 DPI via Ghostscript
      await execFileAsync(GS_EXE, [
        "-dNOPAUSE", "-dBATCH", "-dSAFER",
        "-sDEVICE=png16m",
        "-r200",
        "-dFirstPage=1", "-dLastPage=2",
        "-dMaxBitmap=500000000",
        `-sOutputFile=${path.join(tmpDir, "page-%d.png")}`,
        effectivePath,
      ], { timeout: 90_000 });

      page1Path = path.join(tmpDir, "page-1.png");
      const p2 = path.join(tmpDir, "page-2.png");
      if (existsSync(p2)) page2Path = p2;

    } catch (gsErr) {
      // Ghostscript failed — try Poppler as fallback
      if (!POPPLER_EXE) throw gsErr;
      logger.warn("PDF render: GS failed, falling back to Poppler", {
        filePath,
        error: (gsErr as Error).message,
      });

      // Page 1 (required)
      const pp1Prefix = path.join(tmpDir, "pp1");
      await execFileAsync(POPPLER_EXE, [
        "-r", "200",
        "-png",
        "-f", "1", "-l", "1",
        effectivePath,
        pp1Prefix,
      ], { timeout: 90_000 });

      const pp1Files = (await readdir(tmpDir)).filter(
        (f) => f.startsWith("pp1") && f.endsWith(".png"),
      );
      if (pp1Files.length === 0) {
        throw new Error(`GS and Poppler both failed: ${(gsErr as Error).message}`);
      }
      page1Path = path.join(tmpDir, pp1Files[0]);

      // Page 2 (optional)
      try {
        const pp2Prefix = path.join(tmpDir, "pp2");
        await execFileAsync(POPPLER_EXE, [
          "-r", "200",
          "-png",
          "-f", "2", "-l", "2",
          effectivePath,
          pp2Prefix,
        ], { timeout: 60_000 });
        const pp2Files = (await readdir(tmpDir)).filter(
          (f) => f.startsWith("pp2") && f.endsWith(".png"),
        );
        if (pp2Files.length > 0) page2Path = path.join(tmpDir, pp2Files[0]);
      } catch {
        // Single-page PDF or page 2 unavailable — OK
      }
    }

    // 800px thumbnail
    const thumbBuffer = await sharp(page1Path, { limitInputPixels: false })
      .flatten({ background: "#ffffff" })
      .resize(THUMB_MAX_DIM, THUMB_MAX_DIM, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 }).toBuffer();
    const thumbMeta = await sharp(thumbBuffer).metadata();

    // 1500px hi-res page 1
    const hiresPage1Buffer = await sharp(page1Path, { limitInputPixels: false })
      .flatten({ background: "#ffffff" })
      .resize(PDF_HIRES_DIM, PDF_HIRES_DIM, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 90 }).toBuffer();

    const result: PdfRenderResult = {
      buffer: thumbBuffer,
      width: thumbMeta.width || 0,
      height: thumbMeta.height || 0,
      hiresPage1Buffer,
    };

    // Hi-res page 2 (optional)
    if (page2Path) {
      try {
        const hiresPage2Buffer = await sharp(page2Path, { limitInputPixels: false })
          .flatten({ background: "#ffffff" })
          .resize(PDF_HIRES_DIM, PDF_HIRES_DIM, { fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 90 }).toBuffer();
        const p2Meta = await sharp(hiresPage2Buffer).metadata();
        result.hiresPage2Buffer = hiresPage2Buffer;
        result.hiresPage2Width = p2Meta.width || 0;
        result.hiresPage2Height = p2Meta.height || 0;
      } catch {
        // Page 2 unavailable — result already has page 1
      }
    }

    return result;
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ── Main entry: full fallback chain ─────────────────────────────

export async function renderNativeImage(filePath: string): Promise<RenderResult> {
  // Sharp/libvips does not reliably support \\?\ extended-length paths on Windows.
  // Copy to a short temp path for long inputs, same pattern as renderFile.
  let tmpDir: string | null = null;
  let effectivePath = filePath;
  if (filePath.length > 230) {
    tmpDir = await mkdtemp(path.join(tmpdir(), "popdam-ni-"));
    const dest = path.join(tmpDir, `in${path.extname(filePath)}`);
    await copyFile(withLongPathPrefix(filePath), dest);
    effectivePath = dest;
  }
  try {
    try {
      return await encodeRenditions(sharp(effectivePath, { limitInputPixels: false }).flatten({ background: "#ffffff" }));
    } catch (sharpErr) {
      // Sharp failed (likely CMYK/Lab color space). Try ImageMagick with sRGB conversion.
      if (!IM_EXE) throw sharpErr;
      logger.warn("Sharp native image failed, falling back to ImageMagick", {
        filePath,
        error: (sharpErr as Error).message,
      });
      return await renderWithImageMagickNative(effectivePath);
    }
  } finally {
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function renderFile(
  uncPath: string,
  fileType: "ai" | "psd" | "pdf" | "eps",
  compatWorker?: CompatWorker,
): Promise<RenderResult | PdfRenderResult> {
  if (fileType === "pdf") {
    return renderPdf(uncPath);
  }

  // Retain the source identity, but use the existing PSD engines when an AI
  // filename contains an actual Photoshop file (8BPS), not Illustrator bytes.
  let penPathFailure: string | null = null;
  if (fileType === "ai") {
    let isPsd = false;
    let head = "";
    try {
      const fh = await open(withLongPathPrefix(uncPath), "r");
      try {
        const header = Buffer.alloc(256);
        const { bytesRead } = await fh.read(header, 0, header.length, 0);
        isPsd = bytesRead >= 4 && header.toString("ascii", 0, 4) === "8BPS";
        head = header.toString("latin1", 0, bytesRead);
      } finally { await fh.close(); }
    } catch { /* Preserve ordinary renderer error reporting. */ }
    if (isPsd) return renderFile(uncPath, "psd", compatWorker);
    if (isPenPathExport(head)) {
      try {
        const result = await renderPenPathExport(uncPath);
        logger.info("Pen path export render succeeded", { uncPath });
        return result;
      } catch (e) {
        penPathFailure = `pen-path: ${(e as Error).message}`;
        logger.warn("Pen path export render failed", { uncPath, error: penPathFailure });
      }
    }
  }

  // A few source files named .psd contain PDF bytes. Render their actual
  // content through the existing PDF path without changing source identity.
  if (fileType === "psd") {
    let isPdf = false;
    try {
      const fh = await open(withLongPathPrefix(uncPath), "r");
      try {
        const header = Buffer.alloc(5);
        const { bytesRead } = await fh.read(header, 0, header.length, 0);
        isPdf = bytesRead === header.length && header.toString("ascii") === "%PDF-";
      } finally {
        await fh.close();
      }
    } catch {
      // Keep ordinary renderer error reporting for missing/unreadable files.
    }
    if (isPdf) return renderPdf(uncPath);
  }

  const failures: string[] = penPathFailure ? [penPathFailure] : [];

  // Windows MAX_PATH = 260. Copy to a short-path temp so all renderers can open the file.
  // Sibling lookup still uses uncPath to scan the original directory.
  let effectivePath = uncPath;
  let shortPathTmp: string | null = null;
  if (uncPath.length > 230) {
    shortPathTmp = await mkdtemp(path.join(tmpdir(), "popdam-lp-"));
    const dest = path.join(shortPathTmp, `in${path.extname(uncPath)}`);
    await copyFile(withLongPathPrefix(uncPath), dest);
    effectivePath = dest;
    logger.info("Long path resolved to temp for render", { length: uncPath.length });
  }

  try {
    // EPS: Ghostscript → Inkscape → sibling.
    // Sharp can't decode raw PostScript; Poppler is PDF-only.
    // The AI compat pre-check is intentionally skipped — EPS headers look identical
    // to "no PDF compat" AI files (%!PS-Adobe- without %PDF-), so the check would
    // falsely skip GS for every EPS file.
    if (fileType === "eps") {
      try {
        const result = await renderWithGhostscript(effectivePath);
        logger.info("Ghostscript EPS render succeeded", { uncPath });
        return result;
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`ghostscript: ${msg}`);
        logger.warn("Ghostscript EPS failed", { uncPath, error: msg });
      }

      try {
        const result = await renderWithInkscape(effectivePath);
        logger.info("Inkscape EPS render succeeded", { uncPath });
        return result;
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`inkscape: ${msg}`);
        logger.warn("Inkscape EPS failed", { uncPath, error: msg });
      }

      try {
        const result = await renderFromSibling(uncPath);
        logger.info("Sibling EPS render succeeded", { uncPath });
        return result;
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`sibling: ${msg}`);
        logger.warn("Sibling not found for EPS", { uncPath });
      }

      throw new Error(`render_failed: ${failures.join(" | ")}`);
    }

    // Pre-flight for AI: detect files saved without PDF compatibility.
    // Sharp, GS, and Poppler all render the /CompatibilityAlert notice page rather than
    // real artwork for these files — skip them.  Inkscape reads the native AI/SVG format
    // and may still succeed, so it runs regardless.
    let skipPdfRendering = false;
    if (fileType === "ai") {
      try {
        skipPdfRendering = await isAiWithoutPdfCompat(effectivePath);
        if (skipPdfRendering) {
          logger.warn("AI file has no PDF compatibility — skipping Sharp/GS/Poppler", { uncPath });
          failures.push("sharp: skipped (no pdf compat)", "ghostscript: skipped (no pdf compat)", "poppler: skipped (no pdf compat)");
        }
      } catch (e) {
        logger.warn("AI compat pre-check failed, proceeding with normal render", { uncPath, error: (e as Error).message });
      }
    }

    // Step 1: Sharp (both AI and PSD — skipped for non-PDF-compat AI)
    if (!skipPdfRendering) {
      try {
        const result = await renderWithSharp(effectivePath, fileType);
        // For AI: OCR-check that the render is real artwork, not the compat-alert placeholder.
        // Sharp, GS, and Poppler all "succeed" on files that embed the /CompatibilityAlert page.
        if (fileType === "ai" && compatWorker && await isCompatAlertBuffer(result.buffer, compatWorker)) {
          failures.push("sharp: compat-alert placeholder detected");
          logger.warn("Sharp produced compat-alert placeholder — falling through", { uncPath });
        } else {
          logger.info("Sharp render succeeded", { uncPath });
          return result;
        }
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`sharp: ${msg}`);
        logger.warn("Sharp failed", { uncPath, error: msg });
      }
    }

    // Step 2a: Ghostscript (AI only — skipped for non-PDF-compat AI)
    if (fileType === "ai" && !skipPdfRendering) {
      try {
        const result = await renderWithGhostscript(effectivePath);
        if (compatWorker && await isCompatAlertBuffer(result.buffer, compatWorker)) {
          failures.push("ghostscript: compat-alert placeholder detected");
          logger.warn("Ghostscript produced compat-alert placeholder — falling through", { uncPath });
        } else {
          logger.info("Ghostscript render succeeded", { uncPath });
          return result;
        }
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`ghostscript: ${msg}`);
        logger.warn("Ghostscript failed", { uncPath, error: msg });
      }
    }

    // Step 2c: Poppler/pdftoppm (AI only — skipped for non-PDF-compat AI)
    if (fileType === "ai" && !skipPdfRendering) {
      try {
        const result = await renderWithPoppler(effectivePath);
        if (compatWorker && await isCompatAlertBuffer(result.buffer, compatWorker)) {
          failures.push("poppler: compat-alert placeholder detected");
          logger.warn("Poppler produced compat-alert placeholder — falling through", { uncPath });
        } else {
          logger.info("Poppler render succeeded", { uncPath });
          return result;
        }
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`poppler: ${msg}`);
        logger.warn("Poppler failed", { uncPath, error: msg });
      }
    }

    // Step 2d: Inkscape (AI only — independent engine, no PDF dependency)
    // Runs even for non-PDF-compat files because Inkscape reads native AI/SVG format.
    // Not OCR-checked: Inkscape reads the native vector layer, not the PDF compat layer,
    // so it won't produce the compat-alert page.
    if (fileType === "ai") {
      try {
        const result = await renderWithInkscape(effectivePath);
        logger.info("Inkscape render succeeded", { uncPath });
        return result;
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`inkscape: ${msg}`);
        logger.warn("Inkscape failed", { uncPath, error: msg });
      }
    }

    // Step 2e: ImageMagick (PSD only — handles 16-bit, smart objects, complex layers)
    // NOTE: ImageMagick is NOT used for .ai because it delegates to Ghostscript
    // internally, so it would fail on the same files GS already failed on.
    if (fileType === "psd") {
      try {
        const result = await renderWithImageMagick(effectivePath);
        logger.info("ImageMagick render succeeded", { uncPath });
        return result;
      } catch (e) {
        const msg = (e as Error).message;
        failures.push(`imagemagick: ${msg}`);
        logger.warn("ImageMagick failed", { uncPath, error: msg });
      }
    }

    // Step 3: Sibling image (both AI and PSD)
    // Uses uncPath (original) so the directory scan finds siblings next to the real file.
    // Not OCR-checked: sibling images are real artwork, never the compat-alert page.
    try {
      const result = await renderFromSibling(uncPath);
      logger.info("Sibling render succeeded", { uncPath });
      return result;
    } catch (e) {
      const msg = (e as Error).message;
      failures.push(`sibling: ${msg}`);
      logger.warn("Sibling not found", { uncPath });
    }

    // Last resort for PSD: its own saved RGB Photoshop thumbnail. Layer
    // corruption must not hide an intact original preview; keep both guards.
    if (fileType === "psd") {
      try {
        const result = await renderEmbeddedPsdPreview(effectivePath);
        logger.info("Embedded original PSD preview recovered", { uncPath, width: result.width, height: result.height });
        return result;
      } catch (e) { failures.push(`embedded-psd: ${(e as Error).message}`); }
    }

    // Last resort: the same source file's saved XMP artwork preview. Never
    // replace a successful full render, accept blank/notices, or enlarge it.
    if (fileType === "ai") {
      try {
        const result = await renderEmbeddedAiPreview(effectivePath);
        logger.info("Embedded original AI preview recovered", { uncPath, width: result.width, height: result.height });
        return result;
      } catch (e) {
        failures.push(`embedded: ${(e as Error).message}`);
      }
    }

    throw new Error(`render_failed: ${failures.join(" | ")}`);

  } finally {
    if (shortPathTmp) {
      await rm(shortPathTmp, { recursive: true, force: true }).catch(() => {});
    }
  }
}
