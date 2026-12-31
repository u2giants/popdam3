import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { alertStalledTagging, resetStallAlertsForTests, stallAlertDeps, stalledFiles, STALL_AFTER_MS, STALL_REPEAT_MS, type TaggingProgress } from "./tagging-stall-alert.js";
import type { TerminalRun } from "./terminal-outcomes.js";

const NOW = Date.parse("2026-12-24T20:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
beforeEach(() => resetStallAlertsForTests());

test("files newer than the last tagged file that waited two hours count as stalled", () => {
  assert.deepEqual(
    stalledFiles({ lastTaggedAt: ago(7 * STALL_AFTER_MS), waitingCreatedAt: [ago(STALL_AFTER_MS), ago(3 * STALL_AFTER_MS), ago(60_000)] }, NOW),
    { count: 2, oldest: ago(3 * STALL_AFTER_MS) },
  );
});

test("moving tagging, just-arrived files and old leftovers are not stalled", () => {
  assert.equal(stalledFiles({ lastTaggedAt: ago(60_000), waitingCreatedAt: [ago(3 * STALL_AFTER_MS)] }, NOW), null);
  assert.equal(stalledFiles({ lastTaggedAt: ago(9 * STALL_AFTER_MS), waitingCreatedAt: [ago(STALL_AFTER_MS - 1), ago(20 * STALL_AFTER_MS)] }, NOW), null);
  assert.equal(stalledFiles({ lastTaggedAt: null, waitingCreatedAt: [] }, NOW), null);
});

test("sends one alert a day, names the last error, and tries again after a failed delivery", async () => {
  const sent: TerminalRun[] = [];
  let now = NOW;
  let delivery: "delivered" | "delivery_failed" = "delivery_failed";
  const stopped: TaggingProgress = { lastTaggedAt: ago(9 * STALL_AFTER_MS), waitingCreatedAt: [ago(STALL_AFTER_MS)] };
  const deps = {
    progress: async (key: string) => key === "ai-tag-new" ? stopped : { lastTaggedAt: null, waitingCreatedAt: [] },
    lastError: () => "HTTP 402, billing",
    now: () => now,
    send: async (run: TerminalRun) => { sent.push(run); return delivery; },
  };
  assert.deepEqual(await alertStalledTagging(deps), []);
  delivery = "delivered";
  assert.deepEqual(await alertStalledTagging(deps), ["ai-tag-new"]);
  assert.match(sent[1].error!, /New PopDAM files waiting: at least 1\..*HTTP 402, billing/);
  assert.deepEqual(await alertStalledTagging(deps), []);
  now += STALL_REPEAT_MS;
  assert.deepEqual(await alertStalledTagging(deps), ["ai-tag-new"]);
  assert.equal(sent.length, 3);
});

test("the slow PopSG last-tag read runs only when a file has waited two hours (#2529)", async () => {
  const realFetch = globalThis.fetch;
  const at = (ms: number) => new Date(Date.now() - ms).toISOString();
  const read = async (arrivedAgo: number) => {
    let lastTagReads = 0;
    globalThis.fetch = async input => {
      const url = String(input instanceof Request ? input.url : input);
      let body: unknown = [];
      if (url.includes("/style_guide_files")) body = [{ id: "f1", created_at: at(arrivedAgo) }];
      else if (url.includes("select=updated_at")) { lastTagReads++; body = [{ updated_at: at(9 * STALL_AFTER_MS) }]; }
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const progress = await stallAlertDeps(() => undefined, async () => []).progress("ai-tag-popsg");
      return { lastTagReads, stalled: stalledFiles(progress, Date.now())?.count ?? 0 };
    } finally { globalThis.fetch = realFetch; }
  };
  assert.deepEqual(await read(60_000), { lastTagReads: 0, stalled: 0 });
  assert.deepEqual(await read(2 * STALL_AFTER_MS), { lastTagReads: 1, stalled: 1 });
});
