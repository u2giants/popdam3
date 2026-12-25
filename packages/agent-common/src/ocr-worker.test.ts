import assert from "node:assert/strict";
import test from "node:test";
import { OCR_REOPEN_DELAY_MS, openOcrWorker } from "./ocr-worker.js";

test("a worker that never opens becomes a rejection, and is not reopened at once", async () => {
  let now = 1_000;
  let opened = 0;
  const failing = (_langs: string, _oem: undefined, options: { errorHandler: (error: unknown) => void }) => {
    opened++;
    options.errorHandler("language data missing");
    return new Promise<string>(() => {});
  };
  await assert.rejects(openOcrWorker(failing, () => now), /language data missing/);
  await assert.rejects(openOcrWorker(failing, () => now), /language data missing/);
  assert.equal(opened, 1);
  now += OCR_REOPEN_DELAY_MS;
  assert.equal(await openOcrWorker(async () => "worker", () => now), "worker");
});

test("an error after the worker opened goes to the failed call only", async () => {
  let report: (error: unknown) => void = () => {};
  const worker = await openOcrWorker(async (_langs, _oem, options) => {
    report = options.errorHandler;
    return "worker";
  }, () => Number.MAX_SAFE_INTEGER);
  assert.doesNotThrow(() => report("unreadable image"));
  assert.equal(worker, "worker");
});
