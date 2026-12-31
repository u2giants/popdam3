// #2543: the queue behind Test, Process and Delete Originals, with made-up files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import type { TiffJob } from "./api-client.js";
import type { TiffJobResult } from "./tiff-compress.js";
import { createTiffWorker, runTiffJob } from "./tiff-jobs.js";

const CREATED = "2019-01-02T03:04:05.000Z";
const job = (mode: string, relative_path = "art/sheet.tif"): TiffJob => ({ id: mode, relative_path, file_created_at: CREATED, mode });

async function inShare(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), "tiff2543-"));
  try {
    await mkdir(path.join(root, "art"));
    await sharp({ create: { width: 200, height: 150, channels: 3, background: "teal" } })
      .tiff({ compression: "none" }).toFile(path.join(root, "art", "sheet.tif"));
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("runs a test job, then removes its kept original", () => inShare(async (root) => {
  const file = path.join(root, "art", "sheet.tif"), size = (await stat(file)).size;
  const jobs = [job("test"), job("delete")];
  const claims: boolean[] = [], busy: boolean[] = [];
  const results: Array<[string, TiffJobResult]> = [];
  const work = createTiffWorker({
    claim: async (afterStart) => (claims.push(afterStart), jobs.shift() ?? null),
    complete: async (done, result) => void results.push([done.mode, result]),
  }, () => root, (b) => busy.push(b));
  await work();
  await work();

  const now = await stat(file);
  assert.ok(now.size < size);
  assert.deepEqual(results, [
    ["test", {
      success: true, new_file_size: now.size, new_filename: "sheet.tif", new_file_modified_at: now.mtime.toISOString(),
      new_file_created_at: CREATED, original_backed_up: true, original_deleted: false,
    }],
    ["delete", { success: true, original_deleted: true }],
  ]);
  assert.deepEqual(await readdir(path.join(root, "art")), ["sheet.tif"]);
  assert.deepEqual(claims, [true, false, false, false], "only the first claim asks for an unfinished job");
  assert.deepEqual(busy, [true, false, true, false]);
}));

test("tells the sync about a compressed file only, and a refusal does not fail the job", () => inShare(async (root) => {
  const told: string[] = [];
  const tell = async (name: string) => { told.push(name); throw new Error("NT_STATUS_LOGON_FAILURE"); };
  assert.equal((await runTiffJob(job("test"), root, tell)).success, true);
  assert.deepEqual(told, ["art/sheet.tif"]);
  assert.equal((await runTiffJob(job("process"), root, tell)).success, false, "already compressed");
  assert.equal((await runTiffJob(job("delete"), root, tell)).success, true);
  assert.deepEqual(told, ["art/sheet.tif"]);
}));

test("an unfinished job is put in order before anything new, until none is left", () => inShare(async (root) => {
  const file = path.join(root, "art", "sheet.tif"), original = await readFile(file);
  await copyFile(file, `${file}.popdam_original.tmp`);
  await writeFile(`${file}.popdam_new.tmp`, "small");
  await writeFile(file, Buffer.concat([Buffer.from("small"), original.subarray(5)]));
  const jobs = [{ ...job("process"), interrupted: true }, { ...job("delete"), interrupted: true }];
  const claims: boolean[] = [], errors: unknown[] = [];
  await createTiffWorker({
    claim: async (recover) => (claims.push(recover), jobs.shift() ?? null),
    complete: async (_job, result) => void errors.push([result.success, result.error]),
  }, () => root, () => {})();
  const again = [false, "The agent restarted during this job. Run it again"];
  assert.deepEqual(errors, [again, again]);
  assert.ok((await readFile(file)).equals(original));
  assert.deepEqual(await readdir(path.join(root, "art")), ["sheet.tif"]);
  assert.deepEqual(claims, [true, true, true]);
}));

test("a result is reported again until the server has it, before the next job", () => inShare(async (root) => {
  const jobs = [job("test"), job("shred")];
  const answers = [new Error("offline"), Object.assign(new Error("down"), { status: 503 }), null, Object.assign(new Error("bad"), { status: 400 })];
  const sent: string[] = [];
  const work = createTiffWorker({
    claim: async () => jobs.shift() ?? null,
    complete: async (done, result) => {
      sent.push(`${done.mode} ${result.original_backed_up === true}`);
      const answer = answers.shift();
      if (answer) throw answer;
    },
  }, () => root, () => {});
  await assert.rejects(work, /offline/);
  await assert.rejects(work, /down/);
  assert.equal(jobs.length, 1, "no new job while a result is waiting");
  await work();
  assert.deepEqual(sent, ["test true", "test true", "test true", "shred false"], "a refused result is given up");
}));

test("a claim that fails is still the first one next time", async () => {
  const claims: boolean[] = [];
  let online = false;
  const work = createTiffWorker({
    claim: async (afterStart) => {
      claims.push(afterStart);
      if (!online) throw new Error("offline");
      return null;
    },
    complete: async () => {},
  }, () => "/nowhere", () => {});
  await assert.rejects(work, /offline/);
  online = true;
  await work();
  assert.deepEqual(claims, [true, true]);
});

test("refuses paths outside the share, excluded folders and unknown jobs", () => inShare(async (root) => {
  for (const [bad, reason] of [
    [job("process", "../sheet.tif"), /./],
    [job("process", "art/@eaDir/sheet.tif"), /excluded/],
    [job("shred"), /Unknown kind of job/],
    [job("process", "art/missing.tif"), /ENOENT/],
    [job("delete"), /^Nothing deleted/],
  ] as const) {
    const result = await runTiffJob(bad, root);
    assert.equal(result.success, false, bad.relative_path);
    assert.match(result.error ?? "", reason);
  }
  assert.deepEqual(await readdir(path.join(root, "art")), ["sheet.tif"]);
}));
