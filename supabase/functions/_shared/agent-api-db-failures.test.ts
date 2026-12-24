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

  it("still records a render that really failed", async () => {
    const db = database(tables(), "windows-render");
    await call("complete-render", { job_id: "job-1", success: false, error: "render timed out" });
    expect(db.rows("render_queue")[0]).toMatchObject({ status: "failed", error_message: "render timed out" });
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
  const cancelled = { status: "cancelled", session_id: "scan-1", findings_so_far: 4 };

  it("hygiene report does not revive a cancelled scan", async () => {
    const db = database(config("HYGIENE_SCAN_REQUEST", cancelled)).fail("select", "admin_config", "HYGIENE_SCAN_REQUEST");
    expect((await call("report-hygiene-findings", { findings: [], session_id: "scan-1" })).status).toBe(500);
    expect((await call("report-hygiene-findings", { findings: [], session_id: "scan-1", done: true })).status).toBe(500);
    expect(db.config("HYGIENE_SCAN_REQUEST")).toEqual(cancelled);
    db.recover();
    expect((await call("report-hygiene-findings", { findings: [], session_id: "scan-1" })).body.cancelled).toBe(true);
  });

  it("reports a final state that could not be saved", async () => {
    const db = database(config("HYGIENE_SCAN_REQUEST", { status: "claimed" })).fail("upsert", "admin_config");
    expect((await call("report-hygiene-findings", { findings: [], session_id: "scan-1", done: true })).status).toBe(500);
    db.recover();
    expect((await call("report-hygiene-findings", { findings: [], session_id: "scan-1", done: true })).status).toBe(200);
    expect(db.config("HYGIENE_SCAN_REQUEST")?.status).toBe("completed");
  });
});

describe("batch jobs", () => {
  const sentinel = { status: "claimed", batch_size: 1, total_ai: 5, processed: 0, found: 0, last_id: "a" };
  const scanned = { results: [{ asset_id: "a", filename: "a.ai", relative_path: "x/a.ai", is_sentinel: true }] };
  const assets = [{ id: "b", filename: "b.ai", relative_path: "x/b.ai", file_type: "ai", is_deleted: false, thumbnail_url: "t" }];

  it("sentinel scan is not completed by a failed read", async () => {
    const db = database({ ...config("AI_SENTINEL_SCAN_REQUEST", sentinel), assets }).fail("select", "assets");
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(500);
    expect(db.config("AI_SENTINEL_SCAN_REQUEST")).toEqual(sentinel);
    db.recover();
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(200);
    expect(db.config("AI_SENTINEL_SCAN_REQUEST")).toMatchObject({ status: "scanning", last_id: "b", found: 1, processed: 1 });
  });

  it("sentinel scan does not count files it could not store", async () => {
    const db = database({ ...config("AI_SENTINEL_SCAN_REQUEST", sentinel), assets }).fail("rpc", "bulk_insert_pdf_text_samples");
    expect((await call("complete-ai-sentinel-scan", scanned)).status).toBe(500);
    expect(db.config("AI_SENTINEL_SCAN_REQUEST")).toEqual(sentinel);
  });

  it("the same scan through the PDF sampler is not completed by a failed read", async () => {
    const sample = { status: "processing", mode: "ai_sentinel", batch_size: 1, total_ai: 5, last_id: "a" };
    const db = database({ ...config("PDF_TEXT_SAMPLE_REQUEST", sample), assets }).fail("select", "assets");
    expect((await call("complete-pdf-text-sample", scanned)).status).toBe(500);
    expect(db.config("PDF_TEXT_SAMPLE_REQUEST")).toEqual(sample);
  });

  it("thumbnail cleanup is not completed by a failed read", async () => {
    const cleanup = { status: "claimed", total: 60, processed: 0, cleaned: 0, last_id: "a" };
    const results = Array.from({ length: 25 }, (_, i) => ({ asset_id: `old-${i}`, file_type: "ai", relative_path: `x/${i}.ai`, is_blank: false }));
    const db = database({ ...config("BLANK_THUMB_CLEANUP_REQUEST", cleanup), assets }).fail("select", "assets");
    expect((await call("complete-blank-thumb-cleanup", { results })).status).toBe(500);
    expect(db.config("BLANK_THUMB_CLEANUP_REQUEST")).toEqual(cleanup);
    db.recover();
    await call("complete-blank-thumb-cleanup", { results });
    expect(db.config("BLANK_THUMB_CLEANUP_REQUEST")).toMatchObject({ status: "scanning", last_id: "b", processed: 25 });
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
  it("ingest stops when the stop flags cannot be read", async () => {
    const db = database().fail("select", "agent_registrations", "agent-1");
    const answer = await call("ingest", { relative_path: "x/a.ai", filename: "a.ai" });
    expect(answer).toMatchObject({ status: 500, body: { error: "Could not read the agent's status record (database error 57014)." } });
    expect(db.writes).toEqual([]);
  });

  it("get-scan-roots answers 500, not 404, when the record cannot be read", async () => {
    const db = database().fail("select", "agent_registrations", "agent-1");
    expect((await call("get-scan-roots")).status).toBe(500);
    db.recover();
    expect((await call("get-scan-roots")).body.scan_roots).toEqual(["/scan"]);
  });

  it("claim-hygiene-scan and complete-sibling-scan report a failed read", async () => {
    database().fail("select", "admin_config");
    expect((await call("claim-hygiene-scan")).status).toBe(500);
    expect((await call("complete-sibling-scan", { request_id: "r1", status: "completed" })).status).toBe(500);
  });

  it("a style guide crawl is not claimed without its folders", async () => {
    const db = database(config("STYLE_GUIDE_CRAWL_REQUEST", { status: "pending" })).fail("select", "admin_config", "STYLE_GUIDE_SCAN_ROOTS");
    expect((await call("claim-style-guide-crawl")).status).toBe(500);
    expect(db.config("STYLE_GUIDE_CRAWL_REQUEST")).toEqual({ status: "pending" });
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
