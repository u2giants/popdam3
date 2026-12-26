import assert from "node:assert/strict";
import test from "node:test";
import { concurrentRunLimit } from "./concurrent-run-limit.js";

const limits = { maxConcurrentRuns: 4, maxConcurrentRunsOffHours: 20 };

for (const [when, utc, expected] of [
  ["9:59 PM EST", "2026-12-26T02:59:59Z", 4],
  ["10 PM EST", "2026-12-26T03:00:00Z", 20],
  ["midnight EST", "2026-12-26T05:00:00Z", 20],
  ["4:59 AM EST", "2026-12-26T09:59:59Z", 20],
  ["5 AM EST", "2026-12-26T10:00:00Z", 4],
  ["9:59 PM EDT, in summer", "2027-07-02T01:59:59Z", 4],
  ["10 PM EDT, in summer", "2027-07-02T02:00:00Z", 20],
  ["5 AM EDT, in summer", "2027-07-02T09:00:00Z", 4],
] as const) test(`${when}: ${expected} jobs`, () => assert.equal(concurrentRunLimit(limits, new Date(utc)), expected));
