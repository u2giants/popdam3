import assert from "node:assert/strict";
import test from "node:test";
import type { OpState } from "../types.js";
import { fillLateLicensing, followColdLion, followMayRun, followWhenDue, maybeFillLateLicensing } from "./late-licensing.js";
import { handleReprocessMetadata } from "./metadata-reprocess.js";

const NOW = Date.parse("2026-12-25T00:00:00Z");

test("walks every page of recent files and adds up what changed", async () => {
  const seen: OpState[] = [];
  const result = await fillLateLicensing(async (op) => {
    seen.push(op);
    return seen.length === 1 ? { ok: true, done: false, nextOffset: "a", checked: 25, updated: 2 } : { ok: true, done: true, checked: 3, updated: 1 };
  }, NOW);
  assert.deepEqual(result, { checked: 28, updated: 3 });
  assert.deepEqual(seen.map((op) => op.cursor), [undefined, "a"]);
  assert.deepEqual(seen[0].params, { mode: "fill-missing-licensing", created_after: "2026-11-10T00:00:00.000Z" });
});

test("stops on a failed page or a page that does not advance", async () => {
  await assert.rejects(fillLateLicensing(async () => ({ ok: false, done: false, error: "boom" }), NOW), /boom/);
  await assert.rejects(fillLateLicensing(async () => ({ ok: true, done: false, nextOffset: "a" }), NOW), /did not advance/);
});

test("the date limit reaches the admin API", async () => {
  let body: Record<string, unknown> = {};
  const fetchImpl = (async (_url: unknown, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ ok: true, done: true }));
  }) as typeof fetch;
  await handleReprocessMetadata({ status: "running", params: { mode: "fill-missing-licensing", created_after: "2026-11-10" } }, fetchImpl, "k");
  assert.equal(body.created_after, "2026-11-10");
});

test("compares every file with ColdLion, page by page, and keeps its place when it must stop", async () => {
  const seen: OpState[] = [];
  const pages = [{ ok: true, done: false, nextOffset: "a", checked: 500, updated: 7 }, { ok: true, done: true, checked: 2, updated: 0 }];
  const step = async (op: OpState) => { seen.push(op); return pages[seen.length - 1]; };
  assert.equal(await followColdLion(step, async () => seen.length < 1), false);
  assert.equal(await followColdLion(step, async () => true), true);
  assert.deepEqual(seen.map((op) => [op.params, op.cursor]), [[{ mode: "follow-coldlion" }, undefined], [{ mode: "follow-coldlion" }, "a"]]);
});

test("a comparison that is interrupted again and again still reaches the last page", async () => {
  const pages = 200;
  const seen: unknown[] = [];
  const step = async (op: OpState) => {
    seen.push(op.cursor);
    const n = op.cursor === undefined ? 0 : Number(String(op.cursor).slice(1));
    return n === pages - 1 ? { ok: true, done: true, checked: 1, updated: 0 } : { ok: true, done: false, nextOffset: `p${n + 1}`, checked: 500, updated: 0 };
  };
  let turns = 0;
  let left = 0;
  const follow = () => { turns++; left = 70; return followColdLion(step, async () => left-- > 0); };
  const start = 3e12;
  for (let check = 0; check < 10; check++) await followWhenDue(start + check * 15 * 60_000, follow);
  assert.equal(turns, 3, "stops asking once the end is reached");
  assert.deepEqual(seen, [undefined, ...Array.from({ length: pages - 1 }, (_, n) => `p${n + 1}`)], "every page once, in order");
});

test("a comparison that nothing interrupts reaches the end in one turn", async () => {
  let n = 0;
  assert.equal(await followColdLion(async () => ++n === 185 ? { ok: true, done: true } : { ok: true, done: false, nextOffset: `q${n}` }, async () => true), true);
  assert.equal(n, 185);
});

test("the comparison waits for scans, jobs and the night", () => {
  const noon = new Date("2026-12-28T17:00:00Z");
  assert.equal(followMayRun({ status: "completed" }, 0, noon), true);
  assert.equal(followMayRun(undefined, 0, noon), true);
  assert.equal(followMayRun({ status: "running" }, 0, noon), false);
  assert.equal(followMayRun(undefined, 1, noon), false);
  assert.equal(followMayRun(undefined, 0, new Date("2026-12-28T06:30:00Z")), false);
});

test("the comparison runs once a day, and again soon after a failure", async () => {
  const day = 24 * 60 * 60_000;
  let follows = 0, fail = true;
  const run = (now: number) => followWhenDue(now, async () => { follows++; if (fail) throw new Error("down"); return true; });
  await assert.rejects(run(4e12), /down/);
  fail = false;
  await run(4e12 + 1);
  await run(4e12 + day);
  assert.equal(follows, 2);
  await run(4e12 + 1 + day);
  assert.equal(follows, 3);
});

test("runs at most every three hours and survives a failure", async () => {
  const run = async () => { throw new Error("down"); };
  assert.equal(maybeFillLateLicensing(run, 1e12), true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(maybeFillLateLicensing(run, 1e12 + 60_000), false);
  assert.equal(maybeFillLateLicensing(run, 1e12 + 3 * 60 * 60_000), true);
});
