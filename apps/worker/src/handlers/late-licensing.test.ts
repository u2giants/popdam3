import assert from "node:assert/strict";
import test from "node:test";
import type { OpState } from "../types.js";
import { fillLateLicensing, followColdLion, keepFilesInLine, maybeFillLateLicensing } from "./late-licensing.js";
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

test("compares every file with ColdLion, page by page", async () => {
  const seen: OpState[] = [];
  const result = await followColdLion(async (op) => {
    seen.push(op);
    return seen.length === 1 ? { ok: true, done: false, nextOffset: "a", checked: 500, updated: 7 } : { ok: true, done: true, checked: 2, updated: 0 };
  }, async () => true);
  assert.deepEqual(result, { checked: 502, updated: 7 });
  assert.deepEqual(seen.map((op) => [op.params, op.cursor]), [[{ mode: "follow-coldlion" }, undefined], [{ mode: "follow-coldlion" }, "a"]]);
});

test("the comparison does nothing until its setting is on", async () => {
  assert.equal(await followColdLion(async () => assert.fail("must not start"), async () => false), null);
});

test("the comparison runs once a day, and again soon after a failure", async () => {
  const day = 24 * 60 * 60_000;
  let fills = 0, follows = 0, fail = true;
  const run = (now: number) => keepFilesInLine(now, async () => { fills++; }, async () => { follows++; if (fail) throw new Error("down"); });
  await assert.rejects(run(2e12), /down/);
  fail = false;
  await run(2e12 + 1);
  await run(2e12 + day);
  assert.deepEqual([fills, follows], [3, 2]);
  await run(2e12 + 1 + day);
  assert.equal(follows, 3);
});

test("runs at most every three hours and survives a failure", async () => {
  const run = async () => { throw new Error("down"); };
  assert.equal(maybeFillLateLicensing(run, 1e12), true);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(maybeFillLateLicensing(run, 1e12 + 60_000), false);
  assert.equal(maybeFillLateLicensing(run, 1e12 + 3 * 60 * 60_000), true);
});
