import { describe, expect, it } from "vitest";
import {
  isActivePdfWork,
  isPdfBackfillAutoRecheckDue,
  isPdfBackfillComplete,
  isPdfRescanMode,
  isPdfRescanQuietHour,
  isPopSgPdfRestartDue,
  pdfBackfillAfterRecheck,
  pdfBackfillAgentType,
} from "./pdf-backfill-state.ts";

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

describe("PDF backfill auto re-check outcome", () => {
  const now = new Date("2026-12-09T03:00:00Z");
  const finished = { status: "completed", completed_at: "2026-12-09T01:00:00Z", stats: { pdf_text: 4 } };

  it("belongs to the bridge when no capable Windows agent is online", () => {
    expect(pdfBackfillAgentType(true)).toBe("windows-render");
    expect(pdfBackfillAgentType(false)).toBe("bridge");
  });

  it("starts a run for new files and only notes the time when there are none", () => {
    expect(pdfBackfillAfterRecheck(finished, 3, now)).toMatchObject({ status: "running", total: 3, remaining: 3, auto_started: true });
    expect(pdfBackfillAfterRecheck(finished, 0, now)).toEqual({ ...finished, last_auto_check_at: now.toISOString() });
  });

  it("waits 15 minutes after a failed count instead of recounting on every heartbeat", () => {
    const failed = pdfBackfillAfterRecheck(finished, null, now);
    expect(failed.status).toBe("completed");
    expect(isPdfBackfillAutoRecheckDue(failed, new Date(now.getTime() + 14 * 60_000))).toBe(false);
    expect(isPdfBackfillAutoRecheckDue(failed, new Date(now.getTime() + 15 * 60_000))).toBe(true);
  });
});

describe("paid transcription eligibility", () => {
  it("covers unread files of the active backfill only", () => {
    const claim = { status: "running", claimed_by_agent_id: "agent", claimed_files: { a: [] }, claim_expires_at_ms: Date.now() + 60_000 };
    expect(isActivePdfWork("a", "agent", claim, true, null)).toBe(true);
    expect(isActivePdfWork("a", "agent", { status: "running" }, true, null)).toBe(false);
    expect(isActivePdfWork("b", "agent", claim, true, null)).toBe(false);
    expect(isActivePdfWork("a", "other", claim, true, null)).toBe(false);
    expect(isActivePdfWork("a", "agent", { ...claim, claim_expires_at_ms: 0 }, true, null)).toBe(false);
    expect(isActivePdfWork("a", "agent", { ...claim, status: "paused" }, true, null)).toBe(false);
    expect(isActivePdfWork("a", "agent", claim, false, null)).toBe(false);
    expect(isActivePdfWork("a", "agent", { ...claim, status: "completed" }, true, null)).toBe(false);
    expect(isActivePdfWork("a", "agent", { ...claim, mode: "indra_rescan" }, true, null)).toBe(false);
    expect(isActivePdfWork("a", "agent", undefined, true, undefined)).toBe(false);
  });

  it("covers a sample request only for the agent that claimed it and the files in it", () => {
    const request = { status: "processing", claimed_by_agent_id: "agent", assets: [{ id: "a" }] };
    expect(isActivePdfWork("a", "agent", null, false, request)).toBe(true);
    expect(isActivePdfWork("b", "agent", null, false, request)).toBe(false);
    expect(isActivePdfWork("a", "other", null, false, request)).toBe(false);
    expect(isActivePdfWork("a", "agent", null, false, { ...request, status: "completed" })).toBe(false);
  });
});
