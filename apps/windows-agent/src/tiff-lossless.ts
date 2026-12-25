/**
 * Lossless TIFF recompression (#2318).
 *
 * Rewrites the container and deflates the stored image bytes. Nothing is ever
 * decoded to colours, so colour space, bit depth, profile, spot and alpha
 * channels, Photoshop layers, resolution and metadata stay as they were stored.
 * Any structure that cannot be carried over in full raises
 * TiffUnsupportedError, and the caller leaves the original alone.
 */

import { open, type FileHandle } from "node:fs/promises";
import { promisify } from "node:util";
import { deflate, inflate } from "node:zlib";

const deflateAsync = promisify(deflate) as (data: Buffer) => Promise<Buffer>;
const inflateAsync = promisify(inflate) as (data: Buffer, options: { maxOutputLength: number }) => Promise<Buffer>;

/** The file is valid or not, but it cannot be recompressed without risk. The message is shown to people. */
export class TiffUnsupportedError extends Error {}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const SHORT = 3, LONG = 4, IFD_TYPE = 13;

const T = {
  WIDTH: 256, HEIGHT: 257, BITS: 258, COMPRESSION: 259, PHOTOMETRIC: 262, FILL_ORDER: 266,
  STRIP_OFFSETS: 273, SAMPLES: 277, ROWS_PER_STRIP: 278, STRIP_COUNTS: 279, PLANAR: 284, PREDICTOR: 317,
  TILE_WIDTH: 322, TILE_LENGTH: 323, TILE_OFFSETS: 324, TILE_COUNTS: 325, SUB_IFDS: 330, SAMPLE_FORMAT: 339,
  YCBCR_SUBSAMPLING: 530,
} as const;

/** Tags whose values point at another directory in the same file. */
const DIRECTORY_TAGS = new Set<number>([T.SUB_IFDS, 34665 /* EXIF */, 34853 /* GPS */, 40965 /* interoperability */]);
const IMAGE_OFFSET_TAGS = new Set<number>([T.STRIP_OFFSETS, T.TILE_OFFSETS]);
/** Tags that recompression is meant to change. Everything else must stay identical. */
const LAYOUT_TAGS = new Set<number>([
  T.COMPRESSION, T.PREDICTOR, T.STRIP_OFFSETS, T.STRIP_COUNTS, T.ROWS_PER_STRIP, T.TILE_OFFSETS, T.TILE_COUNTS,
]);
/** Tags that can hold file positions, or a signature over the file's bytes, that moving data would break. */
const UNMOVABLE_TAGS = new Map<number, string>([
  [288, "free-space records"], [289, "free-space records"],
  [513, "an old-style JPEG image"], [514, "an old-style JPEG image"], [519, "an old-style JPEG image"],
  [520, "an old-style JPEG image"], [521, "an old-style JPEG image"],
  [37500, "camera maker data"], [50706, "camera raw (DNG) data"], [50740, "camera raw (DNG) data"],
  [52545, "a content signature"],
]);
/** Private LONG tags known to hold plain values: IPTC and ImageJ counts. */
const PLAIN_PRIVATE_LONG_TAGS = new Set([33723, 50838]);

/**
 * From here on, a LONG value may be a file position nobody told us about. In an EXIF or GPS
 * directory the standard itself uses higher numbers, such as the picture's width and height.
 */
const FIRST_PRIVATE_TAG = { image: 32768, metadata: 42500 } as const;

const HEADER_BYTES = 8;
const COPY_BYTES = 4 * 1024 * 1024;
const STRIP_TARGET_BYTES = 512 * 1024;
const PARALLEL_SEGMENTS = 8;
const MAX_DIRECTORIES = 10_000;
const DEFLATE = 8;

interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Where the value bytes are stored, inside the entry or elsewhere. */
  pos: number;
  bytes: number;
}

interface Directory {
  entries: Entry[];
  children: Map<number, Directory[]>;
  image: ImageLayout | null;
}

/** How one image's bytes are stored. A segment is a strip or a tile. */
interface ImageLayout {
  compression: number;
  predictor: number;
  tiled: boolean;
  offsets: number[];
  counts: number[];
  /** Set only for images whose stored bytes can be split into rows (compression none, or ours). */
  rows: RowLayout | null;
}

interface RowLayout {
  planes: number;
  rowBytes: number;
  /** Rows of one plane (strips), or rows of one tile. */
  height: number;
  rowsPerSegment: number;
  /** Bytes between a sample and its left neighbour; 0 when the row cannot be differenced. */
  bits: number;
  stride: number;
  differencing: boolean;
}

// ── Reading ─────────────────────────────────────────────────────

class TiffReader {
  private constructor(
    readonly handle: FileHandle,
    readonly size: number,
    readonly littleEndian: boolean,
    readonly directories: Directory[],
    private readonly used: Array<[number, number]>,
  ) {}

  static async open(filePath: string): Promise<TiffReader> {
    const handle = await open(filePath, "r");
    try {
      const size = (await handle.stat()).size;
      if (size < HEADER_BYTES) throw new TiffUnsupportedError("it is not a complete TIFF file");
      const header = await readAt(handle, 0, HEADER_BYTES);
      const order = header.toString("latin1", 0, 2);
      if (order !== "II" && order !== "MM") throw new TiffUnsupportedError("it is not a TIFF file");
      const le = order === "II";
      const version = le ? header.readUInt16LE(2) : header.readUInt16BE(2);
      if (version === 43) throw new TiffUnsupportedError("it uses the BigTIFF format");
      if (version !== 42) throw new TiffUnsupportedError("it is not a standard TIFF file");
      const reader = new TiffReader(handle, size, le, [], [[0, HEADER_BYTES]]);
      const seen = new Set<number>();
      let offset = le ? header.readUInt32LE(4) : header.readUInt32BE(4);
      if (offset === 0) throw new TiffUnsupportedError("it holds no image");
      while (offset !== 0) {
        const { directory, next } = await reader.readDirectory(offset, true, seen);
        reader.directories.push(directory);
        offset = next;
      }
      return reader;
    } catch (e) {
      await handle.close();
      throw e;
    }
  }

  close(): Promise<void> {
    return this.handle.close();
  }

  u16(b: Buffer, at: number): number {
    return this.littleEndian ? b.readUInt16LE(at) : b.readUInt16BE(at);
  }

  u32(b: Buffer, at: number): number {
    return this.littleEndian ? b.readUInt32LE(at) : b.readUInt32BE(at);
  }

  private use(offset: number, length: number): void {
    if (offset < HEADER_BYTES || offset + length > this.size) {
      throw new TiffUnsupportedError("it is damaged: some of its data lies outside the file");
    }
    if (length > 0) this.used.push([offset, offset + length]);
  }

  async numbers(entry: Entry): Promise<number[]> {
    if (entry.type !== SHORT && entry.type !== LONG && entry.type !== IFD_TYPE) {
      throw new TiffUnsupportedError(`it stores tag ${entry.tag} in an unusual way`);
    }
    const raw = await readAt(this.handle, entry.pos, entry.bytes);
    return Array.from({ length: entry.count }, (_, i) => (entry.type === SHORT ? this.u16(raw, i * 2) : this.u32(raw, i * 4)));
  }

  private async readDirectory(offset: number, isImage: boolean, seen: Set<number>): Promise<{ directory: Directory; next: number }> {
    if (seen.has(offset) || seen.size >= MAX_DIRECTORIES) throw new TiffUnsupportedError("it is damaged: its page list repeats");
    seen.add(offset);
    this.use(offset, 2);
    const count = this.u16(await readAt(this.handle, offset, 2), 0);
    const length = 2 + count * 12 + 4;
    this.use(offset, length);
    const raw = await readAt(this.handle, offset, length);

    const entries: Entry[] = [];
    const byTag = new Map<number, Entry>();
    for (let i = 0; i < count; i++) {
      const at = 2 + i * 12;
      const tag = this.u16(raw, at), type = this.u16(raw, at + 2), n = this.u32(raw, at + 4);
      const unit = TYPE_SIZE[type];
      if (!unit) throw new TiffUnsupportedError(`it stores tag ${tag} in an unknown way`);
      if (byTag.has(tag)) throw new TiffUnsupportedError(`it repeats tag ${tag}`);
      const unmovable = UNMOVABLE_TAGS.get(tag);
      if (unmovable) throw new TiffUnsupportedError(`it holds ${unmovable}`);
      const isPrivate = tag >= (isImage ? FIRST_PRIVATE_TAG.image : FIRST_PRIVATE_TAG.metadata);
      const mayBePosition = type === IFD_TYPE || (type === LONG && isPrivate && !PLAIN_PRIVATE_LONG_TAGS.has(tag));
      if (mayBePosition && !DIRECTORY_TAGS.has(tag)) throw new TiffUnsupportedError(`it holds data PopDAM does not know (tag ${tag})`);
      const bytes = unit * n;
      const pos = bytes <= 4 ? offset + at + 8 : this.u32(raw, at + 8);
      if (bytes > 4) this.use(pos, bytes);
      const entry = { tag, type, count: n, pos, bytes };
      entries.push(entry);
      byTag.set(tag, entry);
    }

    const children = new Map<number, Directory[]>();
    for (const entry of entries) {
      if (!DIRECTORY_TAGS.has(entry.tag)) continue;
      const list: Directory[] = [];
      for (const childOffset of await this.numbers(entry)) {
        const child = await this.readDirectory(childOffset, entry.tag === T.SUB_IFDS, seen);
        if (child.next !== 0) throw new TiffUnsupportedError("it chains its embedded images in an unusual way");
        list.push(child.directory);
      }
      children.set(entry.tag, list);
    }

    const image = isImage ? await this.readImage(byTag) : null;
    if (!isImage && [...IMAGE_OFFSET_TAGS].some((tag) => byTag.has(tag))) {
      throw new TiffUnsupportedError("it holds an image where only metadata belongs");
    }
    return { directory: { entries, children, image }, next: this.u32(raw, length - 4) };
  }

  private async readImage(byTag: Map<number, Entry>): Promise<ImageLayout | null> {
    const list = async (tag: number, fallback: number[]) => {
      const entry = byTag.get(tag);
      return entry && entry.count > 0 ? this.numbers(entry) : fallback;
    };
    const one = async (tag: number, fallback: number) => (await list(tag, [fallback]))[0];

    const strips = byTag.has(T.STRIP_OFFSETS), tiled = byTag.has(T.TILE_OFFSETS);
    if (!strips && !tiled) return null;
    if (strips && tiled) throw new TiffUnsupportedError("it stores its image twice, as strips and as tiles");
    const offsets = await list(tiled ? T.TILE_OFFSETS : T.STRIP_OFFSETS, []);
    const counts = await list(tiled ? T.TILE_COUNTS : T.STRIP_COUNTS, []);
    if (offsets.length === 0 || offsets.length !== counts.length) throw new TiffUnsupportedError("its image index is incomplete");
    offsets.forEach((offset, i) => this.use(offset, counts[i]));

    const compression = await one(T.COMPRESSION, 1);
    const predictor = await one(T.PREDICTOR, 1);
    const image: ImageLayout = { compression, predictor, tiled, offsets, counts, rows: null };
    if (compression !== 1 && compression !== DEFLATE) return image;

    const width = await one(T.WIDTH, 0), height = await one(T.HEIGHT, 0), samples = await one(T.SAMPLES, 1);
    let bits = await list(T.BITS, [1]);
    if (bits.length === 1) bits = Array<number>(samples).fill(bits[0]);
    const planar = await one(T.PLANAR, 1), photometric = await one(T.PHOTOMETRIC, -1);
    const sampleFormats = await list(T.SAMPLE_FORMAT, [1]);
    const subsampling = photometric === 6 ? await list(T.YCBCR_SUBSAMPLING, [2, 2]) : [1, 1];
    const separate = planar === 2;
    const sane = width > 0 && height > 0 && samples > 0 && bits.length === samples && bits.every((b) => b > 0)
      && (planar === 1 || separate) && subsampling.every((s) => s === 1) && (await one(T.FILL_ORDER, 1)) === 1
      && (!separate || bits.every((b) => b === bits[0]));
    if (!sane) return image;

    const columns = tiled ? await one(T.TILE_WIDTH, 0) : width;
    const rowBits = columns * (separate ? bits[0] : bits.reduce((a, b) => a + b, 0));
    const rowBytes = Math.ceil(rowBits / 8);
    const planes = separate ? samples : 1;
    const planeHeight = tiled ? await one(T.TILE_LENGTH, 0) : height;
    if (rowBytes === 0 || planeHeight === 0) return image;
    const rowsPerSegment = tiled ? planeHeight : Math.min(await one(T.ROWS_PER_STRIP, 0xffffffff), height);
    if (rowsPerSegment === 0) return image;
    const segments = tiled
      ? planes * Math.ceil(width / columns) * Math.ceil(height / planeHeight)
      : planes * Math.ceil(height / rowsPerSegment);
    if (segments !== offsets.length) return image;

    const sampleBits = bits[0];
    const differencing = (sampleBits === 8 || sampleBits === 16) && bits.every((b) => b === sampleBits)
      && photometric !== 6 && sampleFormats.every((f) => f !== 3);
    image.rows = {
      planes, rowBytes, height: planeHeight, rowsPerSegment, bits: sampleBits,
      stride: separate ? 1 : samples, differencing,
    };
    if (compression === 1 && counts.some((c, i) => c !== segmentRows(image, i) * rowBytes)) image.rows = null;
    return image;
  }

  /** Bytes that nothing in the file refers to would be lost, so only empty padding is accepted. */
  async assertNothingUnaccounted(): Promise<void> {
    const gaps: Array<[number, number]> = [];
    let end = 0;
    for (const [from, to] of [...this.used].sort((a, b) => a[0] - b[0])) {
      if (from > end) gaps.push([end, from]);
      end = Math.max(end, to);
    }
    if (end < this.size) gaps.push([end, this.size]);
    for (const [from, to] of gaps) {
      for (let at = from; at < to; at += COPY_BYTES) {
        const chunk = await readAt(this.handle, at, Math.min(COPY_BYTES, to - at));
        if (!isZero(chunk)) throw new TiffUnsupportedError("it holds extra data outside the TIFF structure");
      }
    }
  }
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const out = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const { bytesRead } = await handle.read(out, done, length - done, position + done);
    if (bytesRead === 0) throw new Error(`unexpected end of file at ${position + done}`);
    done += bytesRead;
  }
  return out;
}

function isZero(b: Buffer): boolean {
  return b.length === 0 || (b[0] === 0 && b.compare(b, 0, b.length - 1, 1, b.length) === 0);
}

/** Rows stored in segment `index`; the last strip of a plane can be short, tiles never are. */
function segmentRows(image: ImageLayout, index: number): number {
  const rows = image.rows!;
  if (image.tiled) return rows.height;
  const perPlane = Math.ceil(rows.height / rows.rowsPerSegment);
  const inPlane = index % perPlane;
  return Math.min(rows.rowsPerSegment, rows.height - inPlane * rows.rowsPerSegment);
}

/** Read `length` image bytes of one plane, from `start`, across the original uncompressed strips. */
async function readPlane(reader: TiffReader, image: ImageLayout, plane: number, start: number, length: number): Promise<Buffer> {
  const rows = image.rows!;
  const perPlane = Math.ceil(rows.height / rows.rowsPerSegment);
  const full = rows.rowsPerSegment * rows.rowBytes;
  const parts: Buffer[] = [];
  for (let at = start; at < start + length;) {
    const strip = Math.floor(at / full), within = at - strip * full;
    const index = plane * perPlane + strip;
    const take = Math.min(image.counts[index] - within, start + length - at);
    parts.push(await readAt(reader.handle, image.offsets[index] + within, take));
    at += take;
  }
  return parts.length === 1 ? parts[0] : Buffer.concat(parts, length);
}

// ── Horizontal differencing (TIFF predictor 2), integer and reversible ──

function difference(data: Buffer, rows: RowLayout, littleEndian: boolean, undo: boolean): void {
  const { rowBytes, stride } = rows;
  const wide = rows.bits === 16;
  const swap = wide && !littleEndian;
  if (swap) data.swap16();
  // readAt, concat and inflate can hand back an unaligned view, so 16-bit rows go through an aligned copy.
  const row = wide ? new Uint16Array(rowBytes / 2) : null;
  const rowView = row ? Buffer.from(row.buffer) : null;
  for (let at = 0; at < data.length; at += rowBytes) {
    if (row && rowView) data.copy(rowView, 0, at, at + rowBytes);
    const samples: Uint16Array | Uint8Array = row ?? data.subarray(at, at + rowBytes);
    if (undo) for (let i = stride; i < samples.length; i++) samples[i] += samples[i - stride];
    else for (let i = samples.length - 1; i >= stride; i--) samples[i] -= samples[i - stride];
    if (rowView) rowView.copy(data, at);
  }
  if (swap) data.swap16();
}

// ── Writing ─────────────────────────────────────────────────────

interface OutEntry {
  tag: number;
  type: number;
  count: number;
  /** New value bytes, or the source entry to copy from. */
  value: Buffer | Entry;
}

class TiffWriter {
  private end = HEADER_BYTES;

  constructor(private readonly handle: FileHandle, private readonly source: TiffReader) {}

  get size(): number {
    return this.end;
  }

  private reserve(length: number): number {
    const at = this.end + (this.end % 2);
    if (at + length > 0xffffffff) throw new TiffUnsupportedError("it is too large for the TIFF format once rewritten");
    this.end = at + length;
    return at;
  }

  private async write(data: Buffer, at: number): Promise<void> {
    let done = 0;
    while (done < data.length) done += (await this.handle.write(data, done, data.length - done, at + done)).bytesWritten;
  }

  async append(data: Buffer): Promise<number> {
    const at = this.reserve(data.length);
    await this.write(data, at);
    return at;
  }

  async copy(from: number, length: number): Promise<number> {
    const at = this.reserve(length);
    for (let done = 0; done < length; done += COPY_BYTES) {
      const chunk = await readAt(this.source.handle, from + done, Math.min(COPY_BYTES, length - done));
      await this.write(chunk, at + done);
    }
    return at;
  }

  numbers(type: number, values: number[]): Buffer {
    const le = this.source.littleEndian;
    const out = Buffer.alloc(values.length * TYPE_SIZE[type]);
    values.forEach((v, i) => {
      if (type === SHORT) { if (le) out.writeUInt16LE(v, i * 2); else out.writeUInt16BE(v, i * 2); }
      else if (le) out.writeUInt32LE(v, i * 4);
      else out.writeUInt32BE(v, i * 4);
    });
    return out;
  }

  async patch32(at: number, value: number): Promise<void> {
    await this.write(this.numbers(LONG, [value]), at);
  }

  async header(firstDirectory: number): Promise<void> {
    await this.write(Buffer.concat([
      Buffer.from(this.source.littleEndian ? "II" : "MM", "latin1"), this.numbers(SHORT, [42]), this.numbers(LONG, [firstDirectory]),
    ]), 0);
  }

  /** Write one directory with everything it refers to. Returns where it is and where its "next page" pointer is. */
  async directory(source: Directory): Promise<{ at: number; nextPointerAt: number }> {
    const changed = new Map<number, OutEntry>();
    const set = (tag: number, type: number, values: number[]) =>
      changed.set(tag, { tag, type, count: values.length, value: this.numbers(type, values) });

    const image = source.image;
    if (image) {
      const offsetTag = image.tiled ? T.TILE_OFFSETS : T.STRIP_OFFSETS;
      if (image.compression === 1) {
        const stored = await this.compressImage(image);
        set(offsetTag, LONG, stored.offsets);
        set(image.tiled ? T.TILE_COUNTS : T.STRIP_COUNTS, LONG, stored.counts);
        if (!image.tiled) set(T.ROWS_PER_STRIP, LONG, [stored.rowsPerSegment]);
        set(T.COMPRESSION, SHORT, [DEFLATE]);
        if (image.rows!.differencing) set(T.PREDICTOR, SHORT, [2]);
      } else {
        const offsets: number[] = [];
        for (let i = 0; i < image.offsets.length; i++) offsets.push(await this.copy(image.offsets[i], image.counts[i]));
        set(offsetTag, LONG, offsets);
      }
    }
    for (const [tag, children] of source.children) {
      const offsets: number[] = [];
      for (const child of children) offsets.push((await this.directory(child)).at);
      set(tag, source.entries.find((e) => e.tag === tag)!.type, offsets);
    }

    const entries: OutEntry[] = source.entries
      .filter((e) => !changed.has(e.tag))
      .map((e) => ({ tag: e.tag, type: e.type, count: e.count, value: e }));
    entries.push(...changed.values());
    entries.sort((a, b) => a.tag - b.tag);

    const records: Buffer[] = [this.numbers(SHORT, [entries.length])];
    for (const entry of entries) {
      let field: Buffer;
      if (Buffer.isBuffer(entry.value)) {
        field = entry.value.length <= 4
          ? Buffer.concat([entry.value, Buffer.alloc(4 - entry.value.length)])
          : this.numbers(LONG, [await this.append(entry.value)]);
      } else {
        field = entry.value.bytes <= 4
          ? await readAt(this.source.handle, entry.value.pos, 4)
          : this.numbers(LONG, [await this.copy(entry.value.pos, entry.value.bytes)]);
      }
      records.push(this.numbers(SHORT, [entry.tag, entry.type]), this.numbers(LONG, [entry.count]), field);
    }
    records.push(Buffer.alloc(4));
    const block = Buffer.concat(records);
    const at = await this.append(block);
    return { at, nextPointerAt: at + block.length - 4 };
  }

  private async compressImage(image: ImageLayout): Promise<{ offsets: number[]; counts: number[]; rowsPerSegment: number }> {
    const rows = image.rows!;
    const reads: Array<() => Promise<Buffer>> = [];
    let rowsPerSegment = rows.rowsPerSegment;
    if (image.tiled) {
      image.offsets.forEach((offset, i) => reads.push(() => readAt(this.source.handle, offset, image.counts[i])));
    } else {
      // Photoshop often stores a whole image as one strip; readers work better with small ones.
      rowsPerSegment = Math.min(rows.height, Math.max(1, Math.floor(STRIP_TARGET_BYTES / rows.rowBytes)));
      for (let plane = 0; plane < rows.planes; plane++) {
        for (let row = 0; row < rows.height; row += rowsPerSegment) {
          const count = Math.min(rowsPerSegment, rows.height - row);
          reads.push(() => readPlane(this.source, image, plane, row * rows.rowBytes, count * rows.rowBytes));
        }
      }
    }
    const offsets: number[] = [], counts: number[] = [];
    for (let i = 0; i < reads.length; i += PARALLEL_SEGMENTS) {
      const batch = await Promise.all(reads.slice(i, i + PARALLEL_SEGMENTS).map(async (read) => {
        const data = await read();
        if (rows.differencing) difference(data, rows, this.source.littleEndian, false);
        return deflateAsync(data);
      }));
      for (const data of batch) {
        offsets.push(await this.append(data));
        counts.push(data.length);
      }
    }
    return { offsets, counts, rowsPerSegment };
  }
}

function allImages(directories: Directory[]): ImageLayout[] {
  return directories.flatMap((d) => [...(d.image ? [d.image] : []), ...allImages([...d.children.values()].flat())]);
}

/**
 * Write a deflated copy of `sourcePath` to `targetPath`, which must not exist.
 * Throws TiffUnsupportedError when the file cannot be carried over in full.
 */
export async function recompressTiff(sourcePath: string, targetPath: string): Promise<void> {
  const source = await TiffReader.open(sourcePath);
  try {
    const uncompressed = allImages(source.directories).filter((image) => image.compression === 1);
    if (uncompressed.length === 0) throw new TiffUnsupportedError("it is already compressed");
    if (uncompressed.some((image) => !image.rows)) throw new TiffUnsupportedError("it stores its image in an unusual layout");
    if (uncompressed.some((image) => image.predictor !== 1)) throw new TiffUnsupportedError("its compression settings contradict each other");
    await source.assertNothingUnaccounted();

    const handle = await open(targetPath, "wx");
    try {
      const writer = new TiffWriter(handle, source);
      let pointerAt: number | null = null;
      for (const directory of source.directories) {
        const written = await writer.directory(directory);
        if (pointerAt === null) await writer.header(written.at);
        else await writer.patch32(pointerAt, written.at);
        pointerAt = written.nextPointerAt;
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
  } finally {
    await source.close();
  }
}

// ── Checking the stored files against each other ────────────────

/**
 * Compare two stored TIFFs without decoding colours: same pages and embedded
 * images, every tag identical except the compression layout, every image byte
 * identical after inflating.
 */
export async function verifyTiffLossless(originalPath: string, compressedPath: string): Promise<{ ok: boolean; reason?: string }> {
  let original: TiffReader | null = null, compressed: TiffReader | null = null;
  try {
    original = await TiffReader.open(originalPath);
    compressed = await TiffReader.open(compressedPath);
    if (original.littleEndian !== compressed.littleEndian) return { ok: false, reason: "byte order differs" };
    const reason = await compareDirectories(original, original.directories, compressed, compressed.directories, "page");
    return reason ? { ok: false, reason } : { ok: true };
  } catch (e) {
    return { ok: false, reason: `verification error: ${(e as Error).message}` };
  } finally {
    await original?.close();
    await compressed?.close();
  }
}

async function compareDirectories(a: TiffReader, listA: Directory[], b: TiffReader, listB: Directory[], label: string): Promise<string | null> {
  if (listA.length !== listB.length) return `${label} count ${listB.length} != original ${listA.length}`;
  for (let i = 0; i < listA.length; i++) {
    const where = `${label} ${i + 1}`, da = listA[i], db = listB[i];
    const recompressed = da.image?.compression === 1;
    const comparable = (d: Directory) => d.entries.filter((e) =>
      !DIRECTORY_TAGS.has(e.tag) && !(recompressed ? LAYOUT_TAGS : IMAGE_OFFSET_TAGS).has(e.tag));
    const ea = comparable(da), tagsB = new Map(comparable(db).map((e) => [e.tag, e]));
    for (const entry of ea) {
      const other = tagsB.get(entry.tag);
      if (!other) return `${where} lost tag ${entry.tag}`;
      if (other.type !== entry.type || other.count !== entry.count || !(await sameBytes(a, entry.pos, b, other.pos, entry.bytes))) {
        return `${where} tag ${entry.tag} differs`;
      }
    }
    if (tagsB.size !== ea.length) return `${where} gained a tag`;
    const imageProblem = await compareImages(a, da.image, b, db.image);
    if (imageProblem) return `${where} ${imageProblem}`;
    if (da.children.size !== db.children.size) return `${where} lost an embedded directory`;
    for (const [tag, children] of da.children) {
      const problem = await compareDirectories(a, children, b, db.children.get(tag) ?? [], `${where} embedded ${tag}`);
      if (problem) return problem;
    }
  }
  return null;
}

async function sameBytes(a: TiffReader, posA: number, b: TiffReader, posB: number, length: number): Promise<boolean> {
  for (let done = 0; done < length; done += COPY_BYTES) {
    const size = Math.min(COPY_BYTES, length - done);
    const [x, y] = await Promise.all([readAt(a.handle, posA + done, size), readAt(b.handle, posB + done, size)]);
    if (!x.equals(y)) return false;
  }
  return true;
}

async function compareImages(a: TiffReader, ia: ImageLayout | null, b: TiffReader, ib: ImageLayout | null): Promise<string | null> {
  if (!ia || !ib) return ia === ib ? null : "lost its image";
  if (ia.tiled !== ib.tiled) return "changed between strips and tiles";
  if (ia.compression !== 1) {
    for (let i = 0; i < ia.offsets.length; i++) {
      if (ia.counts[i] !== ib.counts[i] || !(await sameBytes(a, ia.offsets[i], b, ib.offsets[i], ia.counts[i]))) return "image data differs";
    }
    return ia.offsets.length === ib.offsets.length ? null : "image data differs";
  }
  const ra = ia.rows, rb = ib.rows;
  if (ib.compression !== DEFLATE || !ra || !rb) return "is not stored as expected";
  if (ib.predictor !== 1 && !(ib.predictor === 2 && rb.differencing)) return "uses an unexpected compression setting";
  if (ra.rowBytes !== rb.rowBytes || ra.planes !== rb.planes || ra.height !== rb.height) return "image layout differs";

  const perPlane = Math.ceil(rb.height / rb.rowsPerSegment);
  for (let i = 0; i < ib.offsets.length; i += PARALLEL_SEGMENTS) {
    const indexes = Array.from({ length: Math.min(PARALLEL_SEGMENTS, ib.offsets.length - i) }, (_, k) => i + k);
    const same = await Promise.all(indexes.map(async (index) => {
      const length = segmentRows(ib, index) * rb.rowBytes;
      const [stored, expected] = await Promise.all([
        readAt(b.handle, ib.offsets[index], ib.counts[index]),
        ia.tiled
          ? readAt(a.handle, ia.offsets[index], ia.counts[index])
          : readPlane(a, ia, Math.floor(index / perPlane), (index % perPlane) * rb.rowsPerSegment * rb.rowBytes, length),
      ]);
      const data = await inflateAsync(stored, { maxOutputLength: length });
      if (data.length !== length) return false;
      if (ib.predictor === 2) difference(data, rb, b.littleEndian, true);
      return data.equals(expected);
    }));
    if (same.includes(false)) return "image data differs";
  }
  return null;
}
