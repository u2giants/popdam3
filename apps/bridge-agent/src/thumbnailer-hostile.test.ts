import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { generateThumbnail } from "./thumbnailer.js";

// #2036: any file on the share reaches the image library.
async function withDir(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "hostile-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("bridge reports a corrupt image and continues", () => withDir(async (dir) => {
  const good = path.join(dir, "good.png");
  const noise = Buffer.from(Array.from({ length: 300 * 300 * 3 }, (_, i) => (i * 31) % 251));
  const png = await sharp(noise, { raw: { width: 300, height: 300, channels: 3 } }).png().toBuffer();
  await writeFile(good, png);

  const cut = path.join(dir, "cut.png");
  await writeFile(cut, png.subarray(0, png.length >> 1));
  await assert.rejects(generateThumbnail(cut, "png"));

  const garbage = path.join(dir, "garbage.jpg");
  await writeFile(garbage, Buffer.alloc(5000, 7));
  await assert.rejects(generateThumbnail(garbage, "jpg"), /unsupported image format/);

  const after = await generateThumbnail(good, "png");
  assert.deepEqual([after.width, after.height], [300, 300]);
}));

test("bridge enforces the pixel limit after the upgrade", () => withDir(async (dir) => {
  // 16,400 x 16,400 is just over the library's limit of 268 million pixels.
  const huge = path.join(dir, "huge.png");
  await sharp({ create: { width: 16_400, height: 16_400, channels: 3, background: "#3366aa" }, limitInputPixels: false })
    .png({ compressionLevel: 1 }).toFile(huge);
  await assert.rejects(generateThumbnail(huge, "png"), /exceeds pixel limit/);
}));

test("bridge thumbnails keep transparency on white and the original colour", () => withDir(async (dir) => {
  const clear = path.join(dir, "clear.png");
  await sharp({ create: { width: 1000, height: 500, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: 500, height: 500, channels: 3, background: "#cc3333" } }, left: 500, top: 0 }])
    .png().toFile(clear);
  const r = await generateThumbnail(clear, "png");
  assert.deepEqual([r.width, r.height], [800, 400]);
  const { data, info } = await sharp(r.buffer).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels).subarray(0, 3)];
  const near = (got: number[], want: number[]) =>
    assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= 4), `${got} is not near ${want}`);
  near(at(100, 200), [255, 255, 255]);
  near(at(700, 200), [0xcc, 0x33, 0x33]);
}));
