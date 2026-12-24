import { describe, expect, it } from "vitest";
import { isPdfBackfillAutoRecheckDue, isPdfBackfillComplete, isPdfRescanMode, isPdfRescanQuietHour, isPopSgPdfRestartDue } from "./pdf-backfill-state.ts";

describe("PDF backfill completion", () => {
  it("remains running while authoritative work remains", () => {
    expect(isPdfBackfillComplete(2)).toBe(false);
    expect(isPdfBackfillComplete(1)).toBe(false);
  });

  it("completes only when the authoritative remainder drains", () => {
    expect(isPdfBackfillComplete(0)).toBe(true);
  });
});

describe("PDF rescan state", () => {
  it("recognises rescan mode only when set", () => {
    expect(isPdfRescanMode({ mode: "indra_rescan" })).toBe(true);
    expect(isPdfRescanMode({})).toBe(false);
    expect(isPdfRescanMode(undefined)).toBe(false);
  });

  it("yields around the nightly grouping job in New York time", () => {
    expect(isPdfRescanQuietHour(new Date("2026-11-03T06:00:00Z"))).toBe(true); // 1:00 AM EST
    expect(isPdfRescanQuietHour(new Date("2026-11-03T05:29:00Z"))).toBe(false); // 12:29 AM EST
    expect(isPdfRescanQuietHour(new Date("2026-11-03T08:00:00Z"))).toBe(false); // 3:00 AM EST
    expect(isPdfRescanQuietHour(new Date("2026-11-03T15:00:00Z"))).toBe(false);
  });
});

describe("PDF backfill auto re-check", () => {
  const now = new Date("2026-12-09T03:00:00Z");
  it("re-checks a finished run an hour after it finished or last checked", () => {
    expect(isPdfBackfillAutoRecheckDue({ status: "completed", completed_at: "2026-12-09T01:59:00Z" }, now)).toBe(true);
    expect(isPdfBackfillAutoRecheckDue({ status: "completed", completed_at: "2026-12-09T02:30:00Z" }, now)).toBe(false);
    expect(isPdfBackfillAutoRecheckDue({ status: "completed", completed_at: "2026-11-15T00:00:00Z", last_auto_check_at: "2026-12-09T02:30:00Z" }, now)).toBe(
      false,
    );
    expect(isPdfBackfillAutoRecheckDue({ status: "completed" }, now)).toBe(true);
  });
  it("never restarts a running, paused or rescan job", () => {
    expect(isPdfBackfillAutoRecheckDue({ status: "running" }, now)).toBe(false);
    expect(isPdfBackfillAutoRecheckDue({ status: "paused" }, now)).toBe(false);
    expect(isPdfBackfillAutoRecheckDue({ status: "completed", mode: "indra_rescan" }, now)).toBe(false);
    expect(isPdfBackfillAutoRecheckDue(undefined, now)).toBe(false);
  });
});

describe("PopSG PDF restart after a crawl", () => {
  const run = { status: "completed", started_at: "2026-12-10T20:03:56Z", completed_at: "2026-12-10T20:04:14Z" };
  const crawl = { status: "completed", completed_at: "2026-12-24T03:07:33Z" };
  it("restarts a finished run once a later crawl completes", () => {
    expect(isPopSgPdfRestartDue(run, crawl)).toBe(true);
    expect(isPopSgPdfRestartDue({ ...run, started_at: "2026-12-24T03:08:00Z" }, crawl)).toBe(false);
  });
  it("never restarts a paused or running job, or after an unfinished or failed crawl", () => {
    expect(isPopSgPdfRestartDue({ ...run, status: "paused" }, crawl)).toBe(false);
    expect(isPopSgPdfRestartDue({ ...run, status: "running" }, crawl)).toBe(false);
    expect(isPopSgPdfRestartDue(run, { status: "claimed" })).toBe(false);
    expect(isPopSgPdfRestartDue(run, { ...crawl, status: "failed" })).toBe(false);
    expect(isPopSgPdfRestartDue(undefined, undefined)).toBe(false);
  });
});
