import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { newYorkDate, recheckStatePath, runWithDailyRecheck } from "./missing-recheck-state.js";

async function withDir(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "recheck-state-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const at = (iso: string) => () => new Date(iso);
const ok = async (recheck: boolean) => ({ refused: undefined as string | undefined, recheck });

test("first scan of the day rechecks, a second scan does not", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    const deps = { now: at("2026-12-24T15:00:00Z") };
    const first = await runWithDailyRecheck(statePath, ok, deps);
    const second = await runWithDailyRecheck(statePath, ok, deps);
    assert.equal(first.recheck, true);
    assert.equal(second.recheck, false);
  });
});

test("next New York day rechecks again", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    await runWithDailyRecheck(statePath, ok, { now: at("2026-12-24T15:00:00Z") });
    const next = await runWithDailyRecheck(statePath, ok, { now: at("2026-12-25T15:00:00Z") });
    assert.equal(next.recheck, true);
  });
});

test("date follows New York, not UTC", () => {
  assert.equal(newYorkDate(new Date("2026-12-25T03:00:00Z")), "2026-12-24");
});

test("a refused run does not count; the next run rechecks", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    const deps = { now: at("2026-12-24T15:00:00Z") };
    await runWithDailyRecheck(statePath, async () => ({ refused: "too_many_missing" }), deps);
    await assert.rejects(readFile(statePath, "utf-8"), { code: "ENOENT" });
    const next = await runWithDailyRecheck(statePath, ok, deps);
    assert.equal(next.recheck, true);
  });
});

test("a thrown error propagates and does not count", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    const deps = { now: at("2026-12-24T15:00:00Z") };
    await assert.rejects(
      runWithDailyRecheck(statePath, async () => { throw new Error("boom"); }, deps),
      { message: "boom" },
    );
    await assert.rejects(readFile(statePath, "utf-8"), { code: "ENOENT" });
  });
});

test("missing state file causes a recheck", async () => {
  await withDir(async (dir) => {
    const result = await runWithDailyRecheck(join(dir, "none.json"), ok, { now: at("2026-12-24T15:00:00Z") });
    assert.equal(result.recheck, true);
  });
});

test("corrupt state file causes a recheck and is warned about", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    await writeFile(statePath, "{not json", "utf-8");
    const warnings: string[] = [];
    const result = await runWithDailyRecheck(statePath, ok, {
      now: at("2026-12-24T15:00:00Z"),
      warn: (m) => warnings.push(m),
    });
    assert.equal(result.recheck, true);
    assert.equal(warnings.length, 1);
  });
});

test("a failed save warns and still returns the result", async () => {
  await withDir(async (dir) => {
    const blocker = join(dir, "blocker");
    await writeFile(blocker, "i am a file", "utf-8");
    const statePath = join(blocker, "s.json");
    const warnings: string[] = [];
    const result = await runWithDailyRecheck(statePath, ok, {
      now: at("2026-12-24T15:00:00Z"),
      warn: (m) => warnings.push(m),
    });
    assert.equal(result.recheck, true);
    // Linux also warns that the blocked path could not be read; Windows reports it as absent.
    assert.equal(warnings.filter((m) => m.startsWith("Could not save")).length, 1);
  });
});

test("a run that starts 11:55 PM New York and ends after midnight saves the earlier date", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    // 11:55 PM EST on 2026-12-23 is 04:55 UTC on 2026-12-24.
    await runWithDailyRecheck(statePath, ok, { now: at("2026-12-24T04:55:00Z") });
    const saved = JSON.parse(await readFile(statePath, "utf-8"));
    assert.deepEqual(saved, { last_full_check: "2026-12-23" });
    const nextMorning = await runWithDailyRecheck(statePath, ok, { now: at("2026-12-24T14:00:00Z") });
    assert.equal(nextMorning.recheck, true);
  });
});

test("recheck state path differs per tenant config and never equals the config path", () => {
  const a = "C:/agents/tenant-a.json";
  const b = "C:/agents/tenant-b.json";
  assert.notEqual(recheckStatePath(a), recheckStatePath(b));
  assert.notEqual(recheckStatePath(a), a);
  assert.equal(recheckStatePath(a), "C:/agents/tenant-a.missing-recheck.json");
  assert.equal(recheckStatePath("C:/agents/config"), "C:/agents/config.missing-recheck.json");
});

test("a run that does not recheck does not write", async () => {
  await withDir(async (dir) => {
    const statePath = join(dir, "s.json");
    const sentinel = JSON.stringify({ last_full_check: "2026-12-24", note: "unchanged" });
    await writeFile(statePath, sentinel, "utf-8");
    const result = await runWithDailyRecheck(statePath, ok, { now: at("2026-12-24T15:00:00Z") });
    assert.equal(result.recheck, false);
    assert.equal(await readFile(statePath, "utf-8"), sentinel);
  });
});
