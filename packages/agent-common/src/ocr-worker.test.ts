import assert from "node:assert/strict";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { openOcrWorker } from "./ocr-worker.ts";

test("failed startup stops its thread and the next file can open immediately", async (t) => {
  let exited = false;
  const failed = openOcrWorker((_langs, _oem, options) => {
    const worker = new Worker("setInterval(() => {}, 1000)", { eval: true });
    t.after(() => worker.terminate());
    worker.once("online", () => options.errorHandler("language data missing"));
    worker.once("exit", () => { exited = true; });
    return new Promise<string>(() => {});
  });
  const next = new Worker("setInterval(() => {}, 1000)", { eval: true });
  t.after(() => next.terminate());
  await assert.rejects(failed, /language data missing/);
  assert.equal(exited, true);
  assert.notEqual(next.threadId, -1);
  assert.equal(await openOcrWorker(async () => "worker"), "worker");
});

test("an error after the worker opened goes to the failed call only", async () => {
  let report: (error: unknown) => void = () => {};
  const worker = await openOcrWorker(async (_langs, _oem, options) => {
    report = options.errorHandler;
    return "worker";
  });
  assert.doesNotThrow(() => report("unreadable image"));
  assert.equal(worker, "worker");
});
