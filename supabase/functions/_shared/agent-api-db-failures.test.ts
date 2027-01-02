import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";

// The real agent-api router and handlers, with a database that can fail (#2054).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const KEY = "synthetic-agent-key";
const agent = (agent_type: string) => ({
  id: "agent-1",
  agent_name: "Synthetic",
  agent_type,
  agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
  metadata: { scan_roots: ["/scan"] },
});

async function call(action: string, body: Record<string, unknown> = {}) {
  const response = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  const answer = await response.json();
  expect(JSON.stringify(answer)).not.toContain("secret-row");
  return { status: response.status, body: answer };
}

function database(tables: Record<string, Record<string, unknown>[]> = {}, agentType = "bridge") {
  return state.db = new FailingDb({ agent_registrations: [agent(agentType)], ...tables });
}
const config = (key: string, value: Record<string, unknown>) => ({ admin_config: [{ key, value }] });

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("complete-render", () => {
  const job = { id: "job-1", asset_id: "asset-1", attempts: 1, status: "claimed" };
  const done = { job_id: "job-1", success: true, thumbnail_url: "https://example.test/t.jpg" };
  const tables = () => ({ render_queue: [{ ...job }], assets: [{ id: "asset-1", thumbnail_url: null, style_group_id: null }] });

  it("complete-render answers 500 when the job read fails", async () => {
    const db = database(tables(), "windows-render").fail("select", "render_queue");
    expect((await call("complete-render", done)).status).toBe(500);
    expect(db.rows("render_queue")).toEqual([job]);
    expect(db.rows("assets")[0].thumbnail_url).toBeNull();
  });

  it("complete-render answers 404 for an unknown job", async () => {
    database({}, "windows-render");
    expect((await call("complete-render", done)).status).toBe(404);
  });

  it("completes a normal render", async () => {
    const db = database(tables(), "windows-render");
    expect((await call("complete-render", done)).status).toBe(200);
    expect(db.rows("render_queue")[0].status).toBe("completed");
    expect(db.rows("assets")[0].thumbnail_url).toBe(done.thumbnail_url);
  });

  it("leaves the job claimed when the agent then reports it failed with that 500", async () => {
    const db = database(tables(), "windows-render").fail("select", "render_queue");
    const first = await call("complete-render", done);
    db.recover();
    const quoted = `agent-api complete-render returned ${first.status}: ${JSON.stringify(first.body)}`;
    const second = await call("complete-render", { job_id: "job-1", success: false, error: quoted });
    expect(second).toMatchObject({ status: 200, body: { ok: true, noop: true } });
    expect(db.rows("render_queue")[0].status).toBe("claimed");
  });

  it("leaves the job claimed when the agent got no answer to its success report (#2187)", async () => {
    const db = database(tables(), "windows-render");
    const error = "agent-api complete-render did not answer within 30 seconds";
    const second = await call("complete-render", { job_id: "job-1", success: false, error });
    expect(second).toMatchObject({ status: 200, body: { ok: true, noop: true } });
    expect(db.rows("render_queue")[0].status).toBe("claimed");
  });

  it("still records a render that really failed", async () => {
    const db = database(tables(), "windows-render");
    await call("complete-render", { job_id: "job-1", success: false, error: "render timed out" });
    expect(db.rows("render_queue")[0]).toMatchObject({ status: "failed", error_message: "render timed out" });
  });

  it("does not mark healthy artwork failed after exhausted render attempts", async () => {
    const healthyDb = database({
      render_queue: [{ ...job, attempts: 5 }],
      assets: [{
        id: "asset-1",
        thumbnail_url: "https://example.test/t.jpg",
        hires_url: "https://example.test/h.jpg",
        thumbnail_error: null,
        style_group_id: null,
      }],
    }, "windows-render");
    expect((await call("complete-render", { job_id: "job-1", success: false, error: "test render failed" })).status).toBe(200);
    expect(healthyDb.rows("render_queue")[0]).toMatchObject({ status: "failed" });
    expect(healthyDb.rows("assets")[0].thumbnail_error).toBeNull();

    const missingDb = database({
      render_queue: [{ ...job, attempts: 5 }],
      assets: [{
        id: "asset-1",
        thumbnail_url: null,
        hires_url: null,
        thumbnail_error: null,
        style_group_id: null,
      }],
    }, "windows-render");
    expect((await call("complete-render", { job_id: "job-1", success: false, error: "render failed" })).status).toBe(200);
    expect(missingDb.rows("assets")[0].thumbnail_error).toBe("no_preview_or_render_failed");
  });
});

describe("complete-sg-render", () => {
  const job = { id: "job-1", style_guide_file_id: "file-1", status: "claimed" };
  const done = { job_id: "job-1", success: true, thumbnail_url: "https://example.test/t.jpg" };

  it("answers 500 when the job read fails, and the job is claimed again", async () => {
    const db = database({ style_guide_render_queue: [{ ...job }], style_guide_files: [{ id: "file-1" }] }, "windows-render")
      .fail("select", "style_guide_render_queue");
    const first = await call("complete-sg-render", done);
    expect(first.status).toBe(500);
    db.recover();
    await call("complete-sg-render", { job_id: "job-1", success: false, error: `agent-api complete-sg-render returned 500: ${JSON.stringify(first.body)}` });
    expect(db.rows("style_guide_render_queue")[0].status).toBe("claimed");
  });

  it("leaves the job claimed when the agent got no answer to its success report (#2187)", async () => {
    const db = database({ style_guide_render_queue: [{ ...job }], style_guide_files: [{ id: "file-1" }] }, "windows-render");
    const error = "agent-api complete-sg-render did not answer within 30 seconds";
    expect((await call("complete-sg-render", { job_id: "job-1", success: false, error })).status).toBe(200);
    expect(db.rows("style_guide_render_queue")[0].status).toBe("claimed");
  });

  it("still accepts a report for a job that no longer exists", async () => {
    database({}, "windows-render");
    expect((await call("complete-sg-render", done)).status).toBe(200);
  });
});

describe("claiming renders", () => {
  it("claim-render reports a failed claim instead of answering that there is no work", async () => {
    database({}, "windows-render").fail("rpc", "claim_render_jobs");
    expect((await call("claim-render")).status).toBe(500);
  });

  it("claim-render does not hand out jobs without a path", async () => {
    const db = database({ assets: [{ id: "asset-1", relative_path: "a/b.ai" }] }, "windows-render").fail("select", "assets");
    db.rpcs.claim_render_jobs = () => [{ id: "job-1", asset_id: "asset-1", attempts: 1 }];
    expect((await call("claim-render")).status).toBe(500);
    db.recover();
    expect((await call("claim-render")).body.job).toMatchObject({ job_id: "job-1", relative_path: "a/b.ai" });
  });

  it("claim-sg-render fails a job only when its file is really gone", async () => {
    const db = database({ style_guide_render_queue: [{ id: "job-1", status: "claimed" }] }, "windows-render").fail("select", "style_guide_files");
    db.rpcs.claim_sg_render_jobs = () => [{ id: "job-1", style_guide_file_id: "file-1" }];
    expect((await call("claim-sg-render")).status).toBe(500);
    expect(db.rows("style_guide_render_queue")[0].status).toBe("claimed");
    db.recover();
    expect((await call("claim-sg-render")).body.job).toBeNull();
    expect(db.rows("style_guide_render_queue")[0].status).toBe("failed");
  });
});

describe("queue-render", () => {
  it("does not queue when the path check cannot be read", async () => {
    const db = database().fail("select", "assets");
    expect((await call("queue-render", { asset_id: "asset-1" })).status).toBe(500);
    expect(db.rows("render_queue")).toEqual([]);
  });

  it("does not queue when the duplicate check cannot be read", async () => {
    const db = database().fail("select", "render_queue");
    expect((await call("queue-render", { asset_id: "asset-1" })).status).toBe(500);
    expect(db.rows("render_queue")).toEqual([]);
  });

  it("queues once, even when two open jobs already exist", async () => {
    const db = database();
    expect((await call("queue-render", { asset_id: "asset-1" })).status).toBe(200);
    db.rows("render_queue").push({ id: "job-2", asset_id: "asset-1", status: "processing" });
    expect((await call("queue-render", { asset_id: "asset-1" })).body.already_queued).toBe(true);
    expect(db.rows("render_queue")).toHaveLength(2);
  });
});

describe("report-hygiene-findings", () => {
  const held = { id: "scan-1", kind: "HYGIENE_SCAN", payload: {}, status: "taken", taken_by: "agent-1", tries: 1, progress: { findings_so_far: 4 } };
  const report = (more = {}) => call("report-hygiene-findings", { findings: [], session_id: "scan-1", ...more });

  it("does not say whether to stop when the request cannot be read, and stops a cancelled scan", async () => {
    const db = database({ agent_requests: [{ ...held, status: "cancelled" }] }, "windows-render").fail("select", "agent_requests");
    expect((await report()).status).toBe(500);
    expect((await report({ done: true })).status).toBe(500);
    db.recover();
    expect((await report()).body.cancelled).toBe(true);
    await report({ done: true, error: "Scan cancelled by user" });
    expect(db.rows("agent_requests")[0].status).toBe("cancelled");
  });

  it("reports a final state that could not be saved", async () => {
    const db = database({ agent_requests: [held] }, "windows-render").fail("rpc", "finish_agent_request");
    expect((await report({ done: true })).status).toBe(500);
    db.recover();
    expect((await report({ done: true })).status).toBe(200);
    expect(db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { total_findings: 4 } });
  });
});

describe("batch jobs", () => {
  const sentinel = {
    id: "scan-1",
    kind: "AI_SENTINEL_SCAN",
    payload: { batch: [{ id: "a" }], batch_size: 1, total_ai: 5, processed: 0, found: 0, last_id: "a" },
    status: "taken",
    taken_by: "agent-1",
    tries: 1,
  };
  const scanned = { results: [{ asset_id: "a", filename: "a.ai", relative_path: "x/a.ai", is_sentinel: true }] };
  const assets = [{ id: "b", filename: "b.ai", relative_path: "x/b.ai", file_type: "ai", is_deleted: false, thumbnail_url: "t" }];

  it("sentinel scan is not completed by a failed read", async () => {
    const db = database({ agent_requests: [sentinel], assets }).fail("select", "assets");
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(500);
    expect(db.rows("agent_requests")).toEqual([sentinel]);
    db.recover();
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(200);
    expect(db.rows("agent_requests")).toMatchObject([
      { status: "done", result: { found: 1, processed: 1 } },
      { status: "waiting", payload: { last_id: "b", found: 1, processed: 1, batch: [{ id: "b" }] } },
    ]);
  });

  it("sentinel scan does not count files it could not store", async () => {
    const db = database({ agent_requests: [sentinel], assets }).fail("rpc", "bulk_insert_pdf_text_samples");
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(500);
    expect(db.rows("agent_requests")).toEqual([sentinel]);
  });

  it("thumbnail cleanup is not completed by a failed read", async () => {
    const results = Array.from({ length: 25 }, (_, i) => ({ asset_id: `old-${i}`, file_type: "ai", relative_path: `x/${i}.ai`, is_blank: false }));
    const batch = results.map(({ asset_id }) => ({ id: asset_id }));
    const cleanup = { ...sentinel, kind: "BLANK_THUMB_CLEANUP", payload: { batch, total: 60, processed: 0, cleaned: 0, last_id: "a" } };
    const db = database({ agent_requests: [cleanup], assets }).fail("select", "assets");
    expect((await call("complete-blank-thumb-cleanup", { results })).status).toBe(500);
    expect(db.rows("agent_requests")).toEqual([cleanup]);
    db.recover();
    await call("complete-blank-thumb-cleanup", { results });
    expect(db.rows("agent_requests")).toMatchObject([
      { status: "done", result: { processed: 25, cleaned: 0 } },
      { status: "waiting", payload: { last_id: "b", processed: 25, batch: [{ id: "b" }] } },
    ]);
  });

  it("a late batch report changes nothing", async () => {
    const ended = [sentinel, { ...sentinel, kind: "BLANK_THUMB_CLEANUP" }].map((request) => ({ ...request, status: "cancelled" }));
    const db = database({ agent_requests: ended, assets });
    const blank = { asset_id: "b", file_type: "ai", relative_path: "x/b.ai", is_blank: true };
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(200);
    expect((await call("complete-blank-thumb-cleanup", { results: [blank] })).status).toBe(200);
    expect(db.writes.filter((write) => /asset|ignore|sample/.test(write.name))).toEqual([]);
  });

  it("claim-pdf-backfill-batch does not answer idle when the request cannot be read", async () => {
    database(config("PDF_BACKFILL", { status: "running" })).fail("select", "admin_config", "PDF_BACKFILL");
    expect((await call("claim-pdf-backfill-batch")).status).toBe(500);
  });

  it("a PDF run is not completed by a failed count", async () => {
    const db = database(config("PDF_BACKFILL", { status: "running" })).fail("rpc", "count_pdf_backfill_remaining");
    db.rpcs.bulk_insert_pdf_text_samples = () => 1;
    const batch = { results: [{ asset_id: "a", filename: "a.pdf", relative_path: "x/a.pdf", extraction_method: "pdf_text" }] };
    expect((await call("complete-pdf-backfill-batch", batch)).status).toBe(500);
    expect(db.writes.map((write) => write.name)).not.toContain("admin_config_apply_counters");
  });
});

describe("requests and settings", () => {
  it("claim-hygiene-scan and complete-sibling-scan report a failed read", async () => {
    database().fail("rpc", "claim_agent_requests").fail("rpc", "finish_agent_request");
    expect((await call("claim-hygiene-scan")).status).toBe(500);
    expect((await call("complete-sibling-scan", { request_id: "r1", status: "completed" })).status).toBe(500);
  });

  it("a style guide crawl is not claimed without its folders", async () => {
    const request = { id: "crawl-1", kind: "STYLE_GUIDE_CRAWL", status: "taken", taken_by: "agent-1", tries: 1, progress: null };
    const db = database({ agent_requests: [request] }).fail("select", "admin_config", "STYLE_GUIDE_SCAN_ROOTS");
    expect((await call("claim-style-guide-crawl")).status).toBe(500);
    expect(db.rows("agent_requests")).toEqual([request]);
    expect(db.rows("style_guide_crawl_runs")).toEqual([]);
  });
});

describe("report-checkin-verification", () => {
  const verified = { checkout_id: "co-1", outcome: "verified", final_hash: "h2", final_size: 9 };
  const tables = () => ({
    asset_checkouts: [{ id: "co-1", asset_id: "asset-1", status: "verifying" }],
    assets: [{ id: "asset-1", quick_hash: "h1", file_size: 5 }],
  });

  it("answers 500, not 404, when the checkout cannot be read", async () => {
    database(tables()).fail("select", "asset_checkouts");
    expect((await call("report-checkin-verification", verified)).status).toBe(500);
  });

  it("keeps the checkout open until the file record is updated", async () => {
    const db = database(tables()).fail("update", "assets");
    expect((await call("report-checkin-verification", verified)).status).toBe(500);
    expect(db.rows("asset_checkouts")[0].status).toBe("verifying");
    db.recover();
    expect((await call("report-checkin-verification", verified)).status).toBe(200);
    expect(db.rows("asset_checkouts")[0].status).toBe("complete");
    expect(db.rows("assets")[0]).toMatchObject({ quick_hash: "h2", file_size: 9 });
  });

  it("reports a release that could not be saved", async () => {
    database(tables()).fail("update", "asset_checkouts");
    expect((await call("report-checkin-verification", { ...verified, outcome: "resolved" })).status).toBe(500);
  });
});

describe("heartbeat", () => {
  const settings = (...requests: Array<[string, unknown]>) => ({
    admin_config: [{ key: "SCAN_ROOTS", value: ["/scan"] }, ...requests.map(([key, value]) => ({ key, value }))],
  });
  const start = (tables: Record<string, Record<string, unknown>[]>, agentType = "bridge") => {
    const db = database(tables, agentType);
    db.rpcs.agent_registrations_apply_metadata = (args) => Object.assign(db.rows("agent_registrations")[0].metadata as object, args.p_set);
    return db;
  };
  const beat = () => call("heartbeat", { counters: {} });

  it("never sends blank settings, and consumes no command, when the settings cannot be read", async () => {
    const db = start(settings());
    (db.rows("agent_registrations")[0].metadata as Record<string, unknown>).force_restart = true;
    db.fail("select", "admin_config");
    expect((await beat()).status).toBe(500);
    expect((db.rows("agent_registrations")[0].metadata as Record<string, unknown>).force_restart).toBe(true);
    db.recover();
    expect((await beat()).status).toBe(200);
  });
});

describe("scan-progress", () => {
  const progress = { session_id: "scan-1", status: "completed", started_at: "2026-01-01T00:00:00.000Z", skipped_dirs: ["a"] };

  it("a late running report does not reopen a finished scan when the status cannot be read", async () => {
    const db = database(config("SCAN_PROGRESS", progress)).fail("select", "admin_config", "SCAN_PROGRESS");
    expect((await call("scan-progress", { session_id: "scan-1", status: "running" })).status).toBe(500);
    expect(db.config("SCAN_PROGRESS")).toEqual(progress);
    db.recover();
    expect((await call("scan-progress", { session_id: "scan-1", status: "running" })).body.skipped).toBe("terminal_status_already_set");
  });

  it("keeps the start time and skipped folders of the same scan only", async () => {
    const db = database(config("SCAN_PROGRESS", { ...progress, status: "running" }));
    await call("scan-progress", { session_id: "scan-1", status: "running" });
    expect(db.config("SCAN_PROGRESS")).toMatchObject({ started_at: progress.started_at, skipped_dirs: ["a"] });
    await call("scan-progress", { session_id: "scan-2", status: "running" });
    expect(db.config("SCAN_PROGRESS")?.started_at).not.toBe(progress.started_at);
    expect(db.config("SCAN_PROGRESS")?.skipped_dirs).toBeUndefined();
  });

  describe("how often a running scan is saved (shared-db#8159)", () => {
    const start = Date.parse("2026-01-01T00:00:00.000Z");
    const report = (body: Record<string, unknown> = {}) => call("scan-progress", { session_id: "scan-1", status: "running", ...body });
    const saved = () => state.db.config("SCAN_PROGRESS");
    const at = (seconds: number) => vi.setSystemTime(start + seconds * 1000);
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      at(0);
      database(config("SCAN_PROGRESS", { session_id: "scan-0", status: "completed" }));
    });
    afterEach(() => vi.useRealTimers());

    it("a running report within 10 seconds of the saved one is not written", async () => {
      await report({ counters: { files_checked: 1 } });
      const first = saved();
      at(9);
      expect((await report({ counters: { files_checked: 2 } })).body).toEqual({ ok: true, skipped: "saved_recently" });
      expect(saved()).toEqual(first);
      at(10);
      await report({ counters: { files_checked: 3 } });
      expect(saved()).toMatchObject({ counters: { files_checked: 3 }, started_at: first?.started_at, updated_at: new Date(start + 10_000).toISOString() });
    });

    it("steady reports are saved every 12 seconds or less, far inside the 3-minute stale limit", async () => {
      const times = new Set<unknown>();
      for (let second = 0; second <= 120; second += 3) {
        at(second);
        await report();
        times.add(saved()?.updated_at);
      }
      const saves = [...times].map((time) => Date.parse(String(time)));
      expect(saves).toHaveLength(11);
      saves.slice(1).forEach((time, i) => expect(time - saves[i]).toBeLessThanOrEqual(12_000));
    });

    it("a new scan, an error and the final report are saved at once", async () => {
      await report();
      at(1);
      await report({ session_id: "scan-2" });
      expect(saved()?.session_id).toBe("scan-2");
      at(2);
      await report({ session_id: "scan-2", error: "synthetic" });
      expect(saved()?.error).toBe("synthetic");
      at(3);
      await report({ session_id: "scan-2", status: "failed", error: "stopped" });
      expect(saved()).toMatchObject({ status: "failed", updated_at: new Date(start + 3000).toISOString() });
    });

    it("a saved time that is missing, unreadable or in the future does not hold back a report", async () => {
      for (const updated_at of [undefined, "not a time", new Date(start + 60_000).toISOString()]) {
        database(config("SCAN_PROGRESS", { session_id: "scan-1", status: "running", updated_at }));
        await report();
        expect(saved()?.updated_at).toBe(new Date(start).toISOString());
      }
    });
  });

  it("asks for the final report again when the scan request could not be closed", async () => {
    const db = start().fail("rpc", "finish_agent_request");
    expect((await call("scan-progress", { session_id: "scan-1", status: "completed" })).status).toBe(500);
    db.recover();
    expect((await call("scan-progress", { session_id: "scan-1", status: "completed" })).status).toBe(200);
    expect(db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { status: "completed" } });
  });

  it("does not replace the scan history when it could not be read", async () => {
    const db = start().fail("select", "admin_config", "SCAN_HISTORY");
    db.rows("admin_config").push({ key: "SCAN_HISTORY", value: [{ session_id: "older" }] });
    expect((await call("scan-progress", { session_id: "scan-1", status: "completed" })).status).toBe(200);
    expect(db.config("SCAN_HISTORY")).toEqual([{ session_id: "older" }]);
  });

  function start() {
    const db = database({ agent_requests: [{ id: "scan-1", kind: "SCAN", status: "taken", taken_by: "agent-1", tries: 1 }] });
    db.rpcs.agent_registrations_apply_metadata = () => ({});
    return db;
  }
});

describe("the group cover after a render", () => {
  const done = { job_id: "job-1", success: true, thumbnail_url: "https://example.test/t.jpg" };
  const tables = () => ({
    render_queue: [{ id: "job-1", asset_id: "asset-1", attempts: 1, status: "claimed" }],
    assets: [{ id: "asset-1", filename: "a.ai", relative_path: "x/a.ai", file_type: "ai", is_deleted: false, thumbnail_url: null, style_group_id: "group-1" }],
    style_groups: [{ id: "group-1", primary_asset_id: null }],
  });

  it("lets the database pick, so a cover a person chose is kept (#2293)", async () => {
    const db = database(tables(), "windows-render");
    const picked = vi.fn();
    db.rpcs.refresh_style_group_primaries = picked;
    expect((await call("complete-render", done)).status).toBe(200);
    expect(picked).toHaveBeenCalledExactlyOnceWith({ p_group_ids: ["group-1"] });
    expect(db.writes.filter((write) => write.name === "style_groups")).toEqual([]);
  });

  it("does not turn a saved render into a failed one", async () => {
    const db = database(tables(), "windows-render").fail("rpc", "refresh_style_group_primaries");
    expect((await call("complete-render", done)).status).toBe(200);
    expect(db.rows("render_queue")[0].status).toBe("completed");
    expect(db.rows("assets")[0].thumbnail_url).toBe(done.thumbnail_url);
  });
});

describe("other reports", () => {
  it("pair answers 500, not a wrong code, when the code cannot be checked", async () => {
    database().fail("select", "agent_pairings");
    expect((await call("pair", { pairing_code: "synthetic-code" })).status).toBe(500);
  });

  it.each(
    [
      ["get-latest-build", {}, "select", "WINDOWS_LATEST_BUILD"],
      ["clear-checkpoint", {}, "delete", "SCAN_CHECKPOINT"],
      ["claim-style-guide-pdf-text", {}, "select", "PDF_BACKFILL"],
    ] as const,
  )("%s reports a database failure", async (action, body, op, key) => {
    const db = database({}, "windows-render").fail(op, "admin_config", key);
    expect((await call(action, body)).status).toBe(500);
    db.recover();
    expect((await call(action, body)).status).toBe(200);
  });
});

describe("ingest", () => {
  // The bridge sends the inode as text; the database API returns the stored number as a number.
  const file = {
    relative_path: "Decor/Synthetic/Sheet A.ai",
    filename: "Sheet A.ai",
    file_type: "ai",
    file_size: 10,
    modified_at: "2026-01-01T00:00:00.000Z",
    quick_hash: "qh-1",
    content_sha256: "sha-1",
    nas_volume: "vol-1",
    nas_ino: "123456",
  };
  // The first ingest creates the row; then the stored number is set as the API would return it.
  async function settled(stored: unknown) {
    const db = database();
    expect((await call("ingest", file)).body.action).toBe("created");
    const row = db.rows("assets")[0];
    // The table defaults, which the harness's insert does not fill in.
    Object.assign(row, { is_deleted: false, file_missing_at: null });
    row.nas_ino = stored;
    db.writes.length = 0;
    return db;
  }
  const assetUpdates = (db: FailingDb) => db.writes.filter((write) => write.name === "assets" && write.op === "update");

  const stopProjection = "force_stop:metadata->force_stop, scan_abort:metadata->scan_abort";

  it.each(["force_stop", "scan_abort"])("reads %s again for the next file and stops on boolean true", async (flag) => {
    const db = database().fail("select", "agent_registrations", "metadata");
    expect((await call("ingest", file)).body.action).toBe("created");
    (db.rows("agent_registrations")[0].metadata as Record<string, unknown>)[flag] = true;
    db.writes.length = 0;
    expect((await call("ingest", file)).status).toBe(403);
    expect(db.writes).toEqual([]);
  });

  it.each([false, undefined, "false", "true"])("allows stop flags stored as %s", async (value) => {
    database({ agent_registrations: [{ ...agent("bridge"), metadata: { force_stop: value, scan_abort: value } }] });
    expect((await call("ingest", file)).body.action).toBe("created");
  });

  it("stops when the stop flags cannot be read", async () => {
    const db = database().fail("select", "agent_registrations", stopProjection);
    const answer = await call("ingest", file);
    expect(answer).toMatchObject({ status: 500, body: { error: "Could not read the agent's status record (database error 57014)." } });
    expect(db.writes).toEqual([]);
  });

  it.each([false, true])("only records a thumbnail error if the picture is still missing (saved concurrently: %s)", async (savedConcurrently) => {
    const db = await settled(123456);
    const row = db.rows("assets")[0];
    Object.assign(row, { thumbnail_url: null, thumbnail_error: null });
    db.fail("select", "assets", "thumbnail_url");
    const from = db.client.from;
    vi.spyOn(db.client, "from").mockImplementation((table) => {
      const query = from(table);
      const update = query.update;
      query.update = (changes: Record<string, unknown>) => {
        if (savedConcurrently && table === "assets" && changes.thumbnail_error) {
          row.thumbnail_url = "https://example.test/picture.jpg";
        }
        return update(changes);
      };
      return query;
    });

    const result = await call("ingest", { ...file, file_size: 20, thumbnail_error: "picture unavailable" });
    expect(result.body.action).toBe("updated");
    expect(row.file_size).toBe(20);
    expect(row.thumbnail_error).toBe(savedConcurrently ? null : "picture unavailable");
    expect(row.thumbnail_url).toBe(savedConcurrently ? "https://example.test/picture.jpg" : null);
  });

  it("an unchanged file writes nothing when its stored number is a number", async () => {
    const db = await settled(123456);
    const seen = db.rows("assets")[0].last_seen_at;
    expect((await call("ingest", file)).body.action).toBe("updated");
    expect(assetUpdates(db)).toEqual([]);
    expect(db.rows("assets")[0].last_seen_at).toBe(seen);
  });

  it("a different number is saved", async () => {
    const db = await settled(999);
    await call("ingest", file);
    expect(db.rows("assets")[0].nas_ino).toBe("123456");
  });

  it("a missing stored number is filled", async () => {
    const db = await settled(null);
    await call("ingest", file);
    expect(db.rows("assets")[0].nas_ino).toBe("123456");
  });

  it("a file sent without a number leaves the stored number alone", async () => {
    const { nas_ino: _omitted, ...withoutNumber } = file;
    const db = await settled(123456);
    expect((await call("ingest", withoutNumber)).body.action).toBe("updated");
    expect(assetUpdates(db)).toEqual([]);
    expect(db.rows("assets")[0].nas_ino).toBe(123456);
  });

  it("a number above 2^53 reaches the database as exact digits", async () => {
    // A stored number above 2^53 is rounded by the API on reading, so it compares as different and is written again, which is harmless.
    const db = await settled(null);
    await call("ingest", { ...file, nas_ino: "9007199254740993" });
    expect(db.rows("assets")[0].nas_ino).toBe("9007199254740993");
  });

  it.each(["12ab", "-5", "1".repeat(21)])("a refused number %s leaves the stored number alone", async (value) => {
    const db = await settled(123456);
    expect((await call("ingest", { ...file, nas_ino: value })).body.action).toBe("updated");
    expect(assetUpdates(db)).toEqual([]);
    expect(db.rows("assets")[0].nas_ino).toBe(123456);
  });

  it("a file moved to a new path keeps its stored number as a number", async () => {
    // The harness compares strictly, so the move is not found by inode; the stored value's type is what is checked.
    const db = await settled(123456);
    const moved = { ...file, relative_path: "Decor/Synthetic/Moved/Sheet A.ai" };
    expect((await call("ingest", moved)).body.action).toBe("moved");
    expect(db.rows("assets")[0].relative_path).toBe(moved.relative_path);
    expect(typeof db.rows("assets")[0].nas_ino).toBe("number");
  });
});

describe("transcribe-style-guide-pdf-page", () => {
  const id = "a5910ae1-fde6-43cd-bcb9-3b0b519d9aa5";
  const content_identity = "0".repeat(32);
  const page = {
    style_guide_file_id: id,
    content_identity,
    model: "meta-direct/muse-ember-1.1",
    image_base64: Buffer.from("89504e470d0a1a0a00000000", "hex").toString("base64"),
  };
  const read = async (extracted_text: string | null, claimed_by = "agent-1") => {
    const request = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", request);
    database({
      style_guide_pdf_text: [{
        style_guide_file_id: id,
        status: "claimed",
        claimed_by,
        content_identity,
        extracted_text,
        claim_expires_at: new Date(Date.now() + 60_000).toISOString(),
      }],
      style_guide_files: [{ id, is_active: true, file_extension: "pdf" }],
    }, "windows-render");
    return { answer: await call("transcribe-style-guide-pdf-page", page), request };
  };

  it("answers an unchanged guide's re-read with its stored text and pays nothing", async () => {
    const { answer, request } = await read(" SHREK cover ");
    expect(answer).toEqual({ status: 200, body: { ok: true, text: "SHREK cover" } });
    expect(request).not.toHaveBeenCalled();
  });

  it("still goes on to the provider step for a guide never read, and refuses another agent's claim", async () => {
    expect((await read(null)).answer.body.text).toBeUndefined();
    expect((await read("SHREK cover", "agent-2")).answer.status).toBe(409);
  });
});
