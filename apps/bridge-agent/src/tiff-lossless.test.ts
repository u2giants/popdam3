// #2318: compression must keep every property of the stored picture, or leave the file alone.
// All files are made up here; each case runs through the real job in process mode.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { mkdtemp, rename, rm, stat, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { compressTiff, copyToNew, deleteKeptOriginal, recoverInterrupted, rewrite, type TiffIo, verifyTiffPagesPreserved } from "./tiff-compress.js";
import { recompressTiff, verifyTiffLossless } from "./tiff-lossless.js";

const BYTE = 1, ASCII = 2, SHORT = 3, LONG = 4, RATIONAL = 5, UNDEFINED = 7;
type Tag = [tag: number, type: number, value: number[] | Buffer];
interface Page {
  w?: number; h?: number; spp?: number; bits?: number; photo?: number;
  float?: boolean; separate?: boolean; tile?: number; rowsPerStrip?: number;
  tags?: Tag[]; sub?: Page; exif?: Tag[];
}

const W = 96, H = 80;
const unit: Record<number, number> = { [BYTE]: 1, [ASCII]: 1, [SHORT]: 2, [LONG]: 4, [RATIONAL]: 8, [UNDEFINED]: 1 };

/** Build an uncompressed TIFF of the given pages. */
function tiff(pages: Page[], { bigEndian = false, trailing = Buffer.alloc(0) } = {}): Buffer {
  const chunks: Buffer[] = [Buffer.alloc(8)];
  let end = 8;
  const add = (b: Buffer) => {
    const at = end;
    chunks.push(b, Buffer.alloc(b.length % 2));
    end += b.length + (b.length % 2);
    return at;
  };
  const put = (type: number, values: number[]) => {
    const wide = type === SHORT ? 2 : 4, b = Buffer.alloc(values.length * wide);
    values.forEach((v, i) => wide === 2
      ? (bigEndian ? b.writeUInt16BE(v, i * 2) : b.writeUInt16LE(v, i * 2))
      : (bigEndian ? b.writeUInt32BE(v, i * 4) : b.writeUInt32LE(v, i * 4)));
    return b;
  };
  const directory = (tags: Tag[]) => {
    const parts = [put(SHORT, [tags.length])];
    for (const [tag, type, value] of [...tags].sort((a, b) => a[0] - b[0])) {
      const raw = Buffer.isBuffer(value) ? value : put(type === SHORT ? SHORT : LONG, value);
      const field = raw.length <= 4 ? Buffer.concat([raw, Buffer.alloc(4 - raw.length)]) : put(LONG, [add(raw)]);
      parts.push(put(SHORT, [tag, type]), put(LONG, [raw.length / unit[type]]), field);
    }
    const buffer = Buffer.concat([...parts, Buffer.alloc(4)]);
    return { at: add(buffer), buffer };
  };
  const image = (p: Page, index: number) => {
    const { w = W, h = H, spp = 3, bits = 8, photo = 2 } = p;
    const sample = (x: number, y: number, c: number) => ((x * 211 + y * 97 + c * 4099 + index * 9001) * (bits > 8 ? 13 : 1)) >>> 0;
    // Rows of `columns` pixels holding the given channels, padded past the image edge for tiles.
    const block = (x0: number, y0: number, columns: number, rows: number, channels: number[]) => {
      const rowBytes = Math.ceil((columns * channels.length * bits) / 8), out = Buffer.alloc(rowBytes * rows);
      for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) channels.forEach((c, k) => {
        if (x0 + x >= w || y0 + y >= h) return;
        const v = sample(x0 + x, y0 + y, c), n = x * channels.length + k, at = y * rowBytes;
        if (bits === 1) out[at + (n >> 3)] |= ((v >> 3) & 1) << (7 - (n & 7));
        else if (bits === 8) out[at + n] = v & 0xff;
        else if (bits === 16) { if (bigEndian) out.writeUInt16BE(v & 0xffff, at + n * 2); else out.writeUInt16LE(v & 0xffff, at + n * 2); }
        else if (bigEndian) out.writeFloatBE((v % 1000) / 1000, at + n * 4);
        else out.writeFloatLE((v % 1000) / 1000, at + n * 4);
      });
      return out;
    };
    const all = Array.from({ length: spp }, (_, c) => c);
    const planes = p.separate ? all.map((c) => [c]) : [all];
    const data: Buffer[] = [];
    if (p.tile) {
      for (const plane of planes) for (let y = 0; y < h; y += p.tile) for (let x = 0; x < w; x += p.tile) data.push(block(x, y, p.tile, p.tile, plane));
    } else {
      const rows = p.rowsPerStrip ?? h;
      for (const plane of planes) for (let y = 0; y < h; y += rows) data.push(block(0, y, w, Math.min(rows, h - y), plane));
    }
    const colours = photo === 5 ? 4 : photo === 2 ? 3 : 1;
    const tags: Tag[] = [
      [256, LONG, [w]], [257, LONG, [h]], [258, SHORT, all.map(() => bits)], [259, SHORT, [1]], [262, SHORT, [photo]],
      [277, SHORT, [spp]], [284, SHORT, [p.separate ? 2 : 1]],
      [282, RATIONAL, [300, 1]], [283, RATIONAL, [300, 1]], [296, SHORT, [2]],
      [p.tile ? 324 : 273, LONG, data.map(add)], [p.tile ? 325 : 279, LONG, data.map((d) => d.length)],
      ...(p.tile ? [[322, LONG, [p.tile]], [323, LONG, [p.tile]]] as Tag[] : [[278, LONG, [p.rowsPerStrip ?? h]]] as Tag[]),
      ...(p.float ? [[339, SHORT, all.map(() => 3)]] as Tag[] : []),
      ...(spp > colours ? [[338, SHORT, Array(spp - colours).fill(0)]] as Tag[] : []),
      ...(p.tags ?? []),
    ];
    if (p.exif) tags.push([34665, LONG, [directory(p.exif).at]]);
    if (p.sub) tags.push([330, LONG, [directory(image(p.sub, index + 50)).at]]);
    return tags;
  };
  const written = pages.map((p, i) => directory(image(p, i)));
  written.forEach((d, i) => put(LONG, [written[i + 1]?.at ?? 0]).copy(d.buffer, d.buffer.length - 4));
  chunks[0].write(bigEndian ? "MM" : "II", "latin1");
  put(SHORT, [42]).copy(chunks[0], 2);
  put(LONG, [written[0].at]).copy(chunks[0], 4);
  return Buffer.concat([...chunks, trailing]);
}

/** Read every tag of every page, written separately from the code under test. */
function tagsOf(b: Buffer): Array<Record<number, string>> {
  const be = b.toString("latin1", 0, 2) === "MM";
  const u16 = (at: number) => (be ? b.readUInt16BE(at) : b.readUInt16LE(at));
  const u32 = (at: number) => (be ? b.readUInt32BE(at) : b.readUInt32LE(at));
  const pages = [];
  for (let at = u32(4); at !== 0;) {
    const n = u16(at), page: Record<number, string> = {};
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12, type = u16(e + 2), length = (unit[type] ?? 1) * u32(e + 4), from = length <= 4 ? e + 8 : u32(e + 8);
      page[u16(e)] = `${type}:${b.subarray(from, from + length).toString("hex")}`;
    }
    pages.push(page);
    at = u32(at + 2 + n * 12);
  }
  return pages;
}
const LAYOUT = [259, 273, 278, 279, 317, 324, 325, 330, 34665];
const kept = (b: Buffer) => tagsOf(b).map((page) => Object.fromEntries(Object.entries(page).filter(([tag]) => !LAYOUT.includes(Number(tag)))));

async function inTempDir(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "tiff2318-"));
  try { await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}
const process = (file: string) => compressTiff(file, "process");

const layers = Buffer.concat([Buffer.from("Adobe Photoshop Document Data Block\0"), Buffer.alloc(3001, 5)]);
const photoshop: Tag[] = [
  [700, BYTE, Buffer.from("<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"/>")],
  [34377, BYTE, Buffer.concat([Buffer.from("8BIM"), Buffer.from([4, 4, 0, 0, 0, 0, 0, 2, 0, 0])])],
  [37724, UNDEFINED, layers],
];
// A real profile from the image library, so ordinary programs accept it.
const cmykProfile = async () => (await sharp(
  await sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } }).withIccProfile("cmyk").toColourspace("cmyk").tiff().toBuffer(),
).metadata()).icc!;

const KINDS: Record<string, Page[]> = {
  "RGB 8-bit": [{}],
  "RGB 16-bit": [{ bits: 16 }],
  "RGB 16-bit with transparency": [{ spp: 4, bits: 16 }],
  "grey 8-bit": [{ spp: 1, photo: 1 }],
  "grey 16-bit": [{ spp: 1, bits: 16, photo: 1 }],
  "black and white 1-bit": [{ spp: 1, bits: 1, photo: 1 }],
  "RGB 32-bit float": [{ bits: 32, float: true }],
  "CMYK 8-bit": [{ spp: 4, photo: 5 }],
  "CMYK 16-bit": [{ spp: 4, bits: 16, photo: 5 }],
  "CMYK with four spot channels": [{ spp: 8, photo: 5 }],
  "CMYK 16-bit with one spot channel": [{ spp: 5, bits: 16, photo: 5 }],
  "RGB with Photoshop layers": [{ tags: photoshop }],
  "CMYK 16-bit with Photoshop layers": [{ spp: 4, bits: 16, photo: 5, tags: photoshop }],
  "CMYK stored channel by channel": [{ spp: 4, photo: 5, separate: true, rowsPerStrip: 7 }],
  "RGB 16-bit in tiles": [{ bits: 16, tile: 32 }],
  "RGB in many strips": [{ rowsPerStrip: 3 }],
  "two pages, 16-bit": [{ bits: 16 }, { bits: 16 }],
  "pages of different size and colour": [{ spp: 4, photo: 5 }, { w: 33, h: 21, bits: 16 }],
  // Photoshop writes the picture size into the EXIF block of nearly every file.
  "Photoshop EXIF block": [{ spp: 4, photo: 5, tags: photoshop, exif: [[36864, UNDEFINED, Buffer.from("0221")], [40961, SHORT, [0xffff]], [40962, LONG, [W]], [40963, LONG, [H]]] }],
  "embedded smaller copy and EXIF": [{ sub: { w: 24, h: 20 }, exif: [[36864, UNDEFINED, Buffer.from("0232")], [37510, UNDEFINED, Buffer.alloc(40, 9)]] }],
};

// Each job starts PowerShell for the file dates, so the cases run side by side.
describe("lossless TIFF compression (#2318)", { concurrency: 6 }, () => {
  for (const [kind, pages] of Object.entries(KINDS)) {
    for (const bigEndian of [false, true]) {
      test(`keeps everything: ${kind}${bigEndian ? " (Mac byte order)" : ""}`, () => inTempDir(async (dir) => {
        const file = path.join(dir, "art.tif"), ref = path.join(dir, "ref.tif");
        const original = tiff(pages, { bigEndian });
        await writeFile(file, original);
        await writeFile(ref, original);

        const result = await process(file);
        assert.equal(result.success, true, result.error);
        assert.equal(result.original_deleted, true, result.error);
        const compressed = await readFile(file);
        assert.ok(compressed.length < original.length, "smaller than the original");
        assert.deepEqual(kept(compressed), kept(original), "every tag outside the compression layout is identical");
        assert.deepEqual(await verifyTiffLossless(ref, file), { ok: true });

        // An ordinary image library sees the same stored samples, not converted ones.
        for (let page = 0; page < pages.length; page++) {
          const read = (f: string) => sharp(f, { page, limitInputChannels: false });
          const [a, b] = await Promise.all([ref, file].map((f) => read(f).metadata()));
          assert.deepEqual([b.space, b.depth, b.channels, b.density, b.width, b.height], [a.space, a.depth, a.channels, a.density, a.width, a.height]);
          assert.equal(b.density, 300);
          const [x, y] = await Promise.all([ref, file].map((f) => read(f).raw({ depth: "ushort" }).toBuffer()));
          assert.ok(x.equals(y), "decoded picture is identical");
        }
        assert.deepEqual((await readdir(dir)).sort(), ["art.tif", "ref.tif"], "no temp or backup file left");
      }));
    }
  }

  test("keeps the colour profile", () => inTempDir(async (dir) => {
    const file = path.join(dir, "art.tif"), icc = await cmykProfile();
    await writeFile(file, tiff([{ w: 1200, h: 900, spp: 4, photo: 5, tags: [[34675, UNDEFINED, icc]] }]));
    const result = await process(file);
    assert.equal(result.success, true, result.error);
    const meta = await sharp(file).metadata();
    assert.equal(meta.space, "cmyk");
    assert.equal(meta.channels, 4);
    assert.ok(meta.icc?.equals(icc));
  }));

  test("compresses a picture larger than one strip and splits it into small ones", () => inTempDir(async (dir) => {
    const file = path.join(dir, "art.tif");
    await writeFile(file, tiff([{ w: 1500, h: 1100, spp: 4, photo: 5 }]));
    const before = (await stat(file)).size, result = await process(file);
    assert.equal(result.success, true, result.error);
    assert.ok((await stat(file)).size < before / 2);
    assert.ok(tagsOf(await readFile(file))[0][279].length > 2 + 8 * 4, "more than one strip");
  }));

  // The old way: decode with the image library and save again. The check must refuse every loss it caused.
  for (const kind of ["RGB 8-bit", "RGB 16-bit", "grey 16-bit", "CMYK 8-bit", "CMYK 16-bit", "CMYK with four spot channels", "RGB with Photoshop layers"]) {
    test(`the check refuses the old conversion: ${kind}`, () => inTempDir(async (dir) => {
      const file = path.join(dir, "art.tif"), old = path.join(dir, "old.tif");
      await writeFile(file, tiff(KINDS[kind]));
      await sharp(file, { pages: -1, limitInputChannels: false }).tiff({ compression: "deflate", predictor: "horizontal" }).toFile(old);
      assert.equal((await verifyTiffLossless(file, old)).ok, false);
    }));
  }

  test("the check names what was lost", () => inTempDir(async (dir) => {
    const a = path.join(dir, "a.tif"), b = path.join(dir, "b.tif"), base: Page = { spp: 4, bits: 16, photo: 5 };
    const icc: Tag = [34675, UNDEFINED, Buffer.alloc(600, 7)];
    await writeFile(a, tiff([{ ...base, tags: [icc, ...photoshop] }, base]));
    const refuses = async (pages: Page[], reason: RegExp) => {
      // Compress a file that already lacks something, and compare it with the full original.
      const lossy = path.join(dir, "lossy.tif");
      await writeFile(lossy, tiff(pages));
      assert.equal((await process(lossy)).success, true);
      const check = await verifyTiffLossless(a, lossy);
      assert.equal(check.ok, false);
      assert.match(check.reason ?? "", reason);
    };
    const full = { ...base, tags: [icc, ...photoshop] };
    await refuses([{ ...base, tags: photoshop }, base], /page 1 lost tag 34675/);
    await refuses([{ ...base, tags: [icc, ...photoshop.slice(0, 2)] }, base], /page 1 lost tag 37724/);
    await refuses([{ ...full, bits: 8 }, base], /page 1 tag 258 differs/);
    await refuses([{ ...full, spp: 5 }, base], /page 1 tag 258 differs/);
    await refuses([full], /page count 1 != original 2/);
    await refuses([base, base], /page 1 lost tag/);
    // Same description, one changed sample on the second page.
    const copy = path.join(dir, "copy.tif"), bytes = tiff([full, base]);
    const secondPage = Buffer.from(tagsOf(bytes)[1][273].split(":")[1], "hex").readUInt32LE(0);
    bytes[secondPage + 1000] ^= 1;
    await writeFile(copy, bytes);
    assert.equal((await process(copy)).success, true);
    assert.equal((await verifyTiffLossless(a, copy)).reason, "page 2 image data differs");
    await writeFile(b, tiff([full, base]));
    assert.equal((await process(b)).success, true);
    assert.deepEqual(await verifyTiffLossless(a, b), { ok: true });
  }));

  const untouched: Record<string, { bytes: () => Buffer | Promise<Buffer>; reason: RegExp }> = {
    "already compressed": { bytes: () => sharp(tiff([{}])).tiff({ compression: "lzw" }).toBuffer(), reason: /already compressed/ },
    "extra data after the picture": { bytes: () => tiff([{}], { trailing: Buffer.from("something else") }), reason: /extra data/ },
    "unknown data that may point into the file": { bytes: () => tiff([{ tags: [[50000, LONG, [123456]]] }]), reason: /does not know \(tag 50000\)/ },
    "unknown data in the EXIF block": { bytes: () => tiff([{ exif: [[50000, LONG, [123456]]] }]), reason: /does not know \(tag 50000\)/ },
  "camera maker data": { bytes: () => tiff([{ exif: [[37500, UNDEFINED, Buffer.alloc(64, 3)]] }]), reason: /camera maker data/ },
    "content signature": { bytes: () => tiff([{ tags: [[52545, UNDEFINED, Buffer.alloc(64, 3)]] }]), reason: /content signature/ },
    "old-style JPEG tags": { bytes: () => tiff([{ tags: [[513, LONG, [8]], [514, LONG, [20]]] }]), reason: /old-style JPEG/ },
    "image index that does not add up": { bytes: () => {
      // Claim one row more than the strip holds.
      const b = tiff([{}]), at = b.lastIndexOf(Buffer.from([0x01, 0x01, 4, 0, 1, 0, 0, 0, H, 0, 0, 0]));
      b[at + 8] = H + 1;
      return b;
    }, reason: /unusual layout/ },
    "a cut-off file": { bytes: () => { const b = tiff([{}, {}]); return b.subarray(0, b.length - 200); }, reason: /damaged/ },
    "BigTIFF": { bytes: () => { const b = tiff([{}]); b.writeUInt16LE(43, 2); return b; }, reason: /BigTIFF/ },
    "not a TIFF": { bytes: () => Buffer.from("this is not a picture at all"), reason: /not a TIFF/ },
  };

  for (const [kind, { bytes, reason }] of Object.entries(untouched)) {
    for (const mode of ["process", "test"] as const) {
      test(`leaves the file alone and says why: ${kind} (${mode})`, () => inTempDir(async (dir) => {
        const file = path.join(dir, "art.tif");
        const original = Buffer.from(await bytes());
        await writeFile(file, original);
        const result = await compressTiff(file, mode);
        assert.equal(result.success, false);
        assert.match(result.error ?? "", /^Left unchanged: /);
        assert.match(result.error ?? "", reason);
        assert.ok((await readFile(file)).equals(original), "original is byte for byte the same");
        assert.deepEqual(await readdir(dir), ["art.tif"]);
      }));
    }
  }

  // #2543: the artwork on the main file server is rewritten in place.
  const MODIFIED = new Date("2020-03-04T05:06:07.890Z");
  const artwork = async (dir: string) => {
    const file = path.join(dir, "art.tif"), original = tiff([{ spp: 4, bits: 16, photo: 5, tags: [...photoshop, [37510, UNDEFINED, Buffer.alloc(9000, "note ")]] }]);
    await writeFile(file, original);
    await utimes(file, MODIFIED, MODIFIED);
    return { file, original, kept: path.join(dir, "art_big.tif"), before: await stat(file) };
  };
  /** Runs `after` once the compressed content is in the artwork. */
  const afterInstall = (after: (file: string) => Promise<void>): TiffIo => ({
    copyToNew,
    rewrite: async (from, to, expected, dates, wrote) => {
      await rewrite(from, to, expected, dates, wrote);
      if (from.endsWith(".popdam_new.tmp")) await after(to).finally(async () => wrote(await stat(to)));
    },
  });
  const damage = async (file: string) => {
    const bytes = await readFile(file);
    bytes[40] ^= 0xff; // inside the first strip
    await writeFile(file, bytes);
  };

  for (const mode of ["process", "test"] as const) {
    test(`the artwork stays the same file with the same dates (${mode})`, () => inTempDir(async (dir) => {
      const { file, original, kept, before } = await artwork(dir);
      const result = await compressTiff(file, mode);
      assert.equal(result.success, true, result.error);
      const now = await stat(file);
      assert.ok(now.size < before.size);
      assert.equal(result.new_file_size, now.size);
      assert.deepEqual([now.ino, now.birthtimeMs, now.mode], [before.ino, before.birthtimeMs, before.mode]);
      assert.equal(now.mtime.toISOString(), MODIFIED.toISOString());
      assert.equal(result.new_file_modified_at, MODIFIED.toISOString());
      assert.deepEqual([result.original_backed_up, result.original_deleted], mode === "test" ? [true, false] : [false, true]);
      assert.deepEqual((await readdir(dir)).sort(), mode === "test" ? ["art.tif", "art_big.tif"] : ["art.tif"]);
      if (mode === "process") return;
      assert.ok((await readFile(kept)).equals(original));
      assert.equal((await stat(kept)).mtime.toISOString(), MODIFIED.toISOString());
      assert.deepEqual(await verifyTiffLossless(kept, file), { ok: true });
      assert.equal((await verifyTiffPagesPreserved(kept, file)).ok, true);
    }));

    test(`a damaged installed file is found and the original is put back (${mode})`, () => inTempDir(async (dir) => {
      const { file, original } = await artwork(dir);
      const result = await compressTiff(file, mode, afterInstall(damage));
      assert.equal(result.success, false);
      assert.match(result.error ?? "", /^Left unchanged: the installed file did not match the original/);
      assert.ok((await readFile(file)).equals(original));
      assert.equal((await stat(file)).mtime.toISOString(), MODIFIED.toISOString());
      assert.deepEqual(await readdir(dir), ["art.tif"]);
    }));

    test(`a write that stops halfway is undone (${mode})`, () => inTempDir(async (dir) => {
      const { file, original } = await artwork(dir);
      const result = await compressTiff(file, mode, afterInstall(async (to) => {
        await writeFile(to, "half");
        throw new Error("disk full");
      }));
      assert.match(result.error ?? "", /^Left unchanged: the compressed file could not be installed \(disk full\)/);
      assert.ok((await readFile(file)).equals(original));
      assert.deepEqual(await readdir(dir), ["art.tif"]);
    }));

    test(`nothing is touched when the original cannot be copied exactly (${mode})`, () => inTempDir(async (dir) => {
      const { file, original } = await artwork(dir);
      const result = await compressTiff(file, mode, {
        copyToNew: async (from, to) => {
          await copyToNew(from, to);
          await damage(to);
        },
        rewrite: () => assert.fail("the artwork is never written"),
      });
      assert.match(result.error ?? "", /^Left unchanged: the original could not be copied first/);
      assert.ok((await readFile(file)).equals(original));
      assert.deepEqual(await readdir(dir), ["art.tif"]);
    }));

    test(`a file that someone saves during the job is kept (${mode})`, () => inTempDir(async (dir) => {
      const { file } = await artwork(dir), saved = tiff([{ spp: 3 }]);
      const result = await compressTiff(file, mode, {
        copyToNew: async (from, to) => {
          await copyToNew(from, to);
          await writeFile(file, saved);
        },
        rewrite,
      });
      assert.match(result.error ?? "", /^Left unchanged: someone saved the file/);
      assert.ok((await readFile(file)).equals(saved));
      assert.deepEqual(await readdir(dir), ["art.tif"]);
    }));
  }

  test("a file of several megabytes is rewritten in parts", () => inTempDir(async (dir) => {
    const file = path.join(dir, "art.tif"), from = path.join(dir, "new");
    const content = randomBytes(3_500_000);
    await writeFile(file, Buffer.alloc(5_000_000, 1));
    await writeFile(from, content);
    const before = await stat(file), states: number[] = [];
    await rewrite(from, file, before, before, (now) => states.push(now.size));
    assert.ok((await readFile(file)).equals(content));
    assert.ok(Math.abs((await stat(file)).mtimeMs - before.mtimeMs) < 1);
    assert.deepEqual(states, [5e6, 5e6, 5e6, 5e6, 3.5e6, 3.5e6]);
  }));

  // A save while the artwork is being rewritten (#2558): the newer file always stays.
  const newer = tiff([{ spp: 3 }]);
  const saves: Record<string, TiffIo> = {
    "before the first byte is written": {
      copyToNew,
      rewrite: (from, to, ...rest) => {
        writeFileSync(to, newer);
        return rewrite(from, to, ...rest);
      },
    },
    "while it is written": {
      copyToNew,
      rewrite: (from, to, expected, dates, wrote) => {
        let first = true;
        return rewrite(from, to, expected, dates, (now) => {
          wrote(now);
          if (first) writeFileSync(to, newer);
          first = false;
        });
      },
    },
    "by swapping in another file": {
      copyToNew,
      rewrite: async (from, to, ...rest) => {
        writeFileSync(`${to}.save`, newer);
        await rename(`${to}.save`, to);
        return rewrite(from, to, ...rest);
      },
    },
    "while the original is put back": {
      copyToNew,
      rewrite: async (from, to, expected, dates, wrote) => {
        if (from.endsWith(".popdam_original.tmp")) writeFileSync(to, newer);
        await rewrite(from, to, expected, dates, wrote);
        throw new Error("disk full");
      },
    },
  };
  for (const [when, io] of Object.entries(saves)) {
    test(`a save during the rewrite is never covered: ${when}`, () => inTempDir(async (dir) => {
      const { file, original } = await artwork(dir);
      const result = await compressTiff(file, "process", io);
      assert.equal(result.success, false);
      assert.match(result.error ?? "", /^Someone saved the file while it was being compressed/);
      assert.ok((await readFile(file)).equals(newer));
      assert.ok((await readFile(`${file}.popdam_original.tmp`)).equals(original));
    }));
  }

  // A restart in the middle of a job (#2558): what is on the disk when the agent stops at once.
  const stopped = async (dir: string, content: (original: Buffer, compressed: Buffer) => Buffer) => {
    const { file, original } = await artwork(dir);
    await recompressTiff(file, `${file}.popdam_new.tmp`);
    await copyToNew(file, `${file}.popdam_original.tmp`);
    await utimes(`${file}.popdam_original.tmp`, MODIFIED, MODIFIED);
    const now = content(original, await readFile(`${file}.popdam_new.tmp`));
    await writeFile(file, now);
    return { file, original, now };
  };
  const cutOff: Record<string, (original: Buffer, compressed: Buffer) => Buffer> = {
    "before the first byte": (original) => original,
    "halfway": (original, compressed) => {
      assert.ok(compressed.length > 4096, "the compressed version has more than one block");
      return Buffer.concat([compressed.subarray(0, 4096), original.subarray(4096)]);
    },
    "before the file is shortened": (original, compressed) => Buffer.concat([compressed, original.subarray(compressed.length)]),
    "before the check": (_original, compressed) => compressed,
    "while the original was put back": (original, compressed) => Buffer.concat([original.subarray(0, 4096), compressed.subarray(4096)]),
  };
  for (const [when, content] of Object.entries(cutOff)) {
    test(`after a restart ${when}, the original is back`, () => inTempDir(async (dir) => {
      const { file, original } = await stopped(dir, content);
      const inode = (await stat(file)).ino;
      const result = await recoverInterrupted(file);
      assert.equal(result.success, false);
      assert.match(result.error ?? "", /^The agent restarted during this job\. Run it again$/);
      assert.ok((await readFile(file)).equals(original));
      assert.equal((await stat(file)).mtime.toISOString(), MODIFIED.toISOString());
      assert.equal((await stat(file)).ino, inode);
      assert.deepEqual(await readdir(dir), ["art.tif"]);
      assert.equal((await compressTiff(file, "process")).success, true);
    }));
  }

  const others: Record<string, (original: Buffer, compressed: Buffer) => Buffer> = {
    "saved by someone": () => newer,
    "the original with one changed byte": (original) => {
      const changed = Buffer.from(original);
      changed[5000] ^= 1;
      return changed;
    },
    "longer than the original": (original) => Buffer.concat([original, Buffer.from("more")]),
  };
  for (const [kind, content] of Object.entries(others)) {
    test(`after a restart, a file that is ${kind} stays`, () => inTempDir(async (dir) => {
      const { file, original, now } = await stopped(dir, content);
      assert.match((await recoverInterrupted(file)).error ?? "", /someone saved the file since\. Their file was kept/);
      assert.ok((await readFile(file)).equals(now));
      assert.ok((await readFile(`${file}.popdam_original.tmp`)).equals(original));
    }));
  }

  test("after a restart before the original was copied, only working files go", () => inTempDir(async (dir) => {
    const { file, original } = await artwork(dir);
    await writeFile(`${file}.popdam_new.tmp`, "part");
    await writeFile(`${file}.popdam_copying.tmp`, "part");
    assert.match((await recoverInterrupted(file)).error ?? "", /Run it again$/);
    assert.ok((await readFile(file)).equals(original));
    assert.deepEqual(await readdir(dir), ["art.tif"]);
  }));

  test("when the original cannot be put back, it stays beside the file and the job says where", () => inTempDir(async (dir) => {
    const { file, original } = await artwork(dir);
    const damaging = afterInstall(damage);
    const result = await compressTiff(file, "process", {
      copyToNew,
      rewrite: (from, ...rest) => {
        if (from.endsWith(".popdam_original.tmp")) throw new Error("disk gone");
        return damaging.rewrite(from, ...rest);
      },
    });
    assert.equal(result.success, false);
    assert.match(result.error ?? "", /could not be put back \(disk gone\)\. The original is in art\.tif\.popdam_original\.tmp/);
    assert.ok((await readFile(`${file}.popdam_original.tmp`)).equals(original));
  }));

  test("a kept original is never overwritten", () => inTempDir(async (dir) => {
    const { file, original, kept } = await artwork(dir), leftover = `${file}.popdam_original.tmp`;
    await writeFile(kept, "another file");
    await writeFile(leftover, "left by a stopped run");
    assert.match((await compressTiff(file, "test")).error ?? "", /^Left unchanged: there is already a file named art_big\.tif/);
    assert.match((await compressTiff(file, "process")).error ?? "", /^Left unchanged: an earlier run was stopped halfway/);
    assert.ok((await readFile(file)).equals(original));
    assert.equal(await readFile(kept, "utf8"), "another file");
    assert.equal(await readFile(leftover, "utf8"), "left by a stopped run");
  }));

  test("Delete Originals removes the kept original of a matching file", () => inTempDir(async (dir) => {
    const { file } = await artwork(dir);
    assert.equal((await compressTiff(file, "test")).success, true);
    const compressed = await readFile(file);
    assert.deepEqual(await deleteKeptOriginal(file), { success: true, original_deleted: true });
    assert.ok((await readFile(file)).equals(compressed));
    assert.deepEqual(await readdir(dir), ["art.tif"]);
    assert.match((await deleteKeptOriginal(file)).error ?? "", /^Nothing deleted: /);
  }));

  const changes: Record<string, (file: string) => Promise<void>> = {
    "one damaged byte": damage,
    "newer artwork": (file) => writeFile(file, tiff([{ spp: 4 }])),
    "a cut-off file": async (file) => writeFile(file, (await readFile(file)).subarray(0, 200)),
  };
  for (const [kind, change] of Object.entries(changes)) {
    test(`Delete Originals keeps the original when the compressed file has ${kind}`, () => inTempDir(async (dir) => {
      const { file, original, kept } = await artwork(dir);
      assert.equal((await compressTiff(file, "test")).success, true);
      await change(file);
      const result = await deleteKeptOriginal(file);
      assert.equal(result.success, false);
      assert.match(result.error ?? "", /^Original kept: /);
      assert.ok((await readFile(kept)).equals(original));
    }));
  }
});
