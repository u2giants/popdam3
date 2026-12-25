import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { alertStalledTagging, resetStallAlertsForTests, stalledFiles, STALL_AFTER_MS, STALL_REPEAT_MS, type TaggingProgress } from "./tagging-stall-alert.js";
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
