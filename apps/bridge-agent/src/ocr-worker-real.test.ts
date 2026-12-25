/** Issue 2188: the real tesseract.js, with language data it cannot load. */
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createWorker } from "tesseract.js";
import { openOcrWorker } from "./common/ocr-worker.js";

test("a real text recognition failure rejects instead of throwing outside any promise", { timeout: 30_000 }, async (t) => {
  const thrown: unknown[] = [];
  const record = (error: unknown) => { thrown.push(error); };
  process.on("uncaughtException", record);
  t.after(() => process.off("uncaughtException", record));
  await assert.rejects(openOcrWorker((langs, oem, options) =>
    createWorker(langs, oem, { ...options, langPath: join(tmpdir(), "no-such-language-data"), cacheMethod: "none" })));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(thrown, []);
  // The worker that failed to open keeps this test file's process alive.
  setTimeout(() => process.exit(), 500).unref();
});
