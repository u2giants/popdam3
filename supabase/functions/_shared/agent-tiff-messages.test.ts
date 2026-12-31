import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";

// Good and bad TIFF messages against the real router (#2108).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const KEY = "synthetic-agent-key";
const DATE = "2026-01-02T03:04:05.678Z";

async function send(action: string, body: Record<string, unknown>) {
  const response = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
  vi.unstubAllGlobals();
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
  state.db = new FailingDb({
    agent_registrations: [{
      id: "agent-1",
      agent_name: "Synthetic",
      agent_type: "bridge",
      agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
      metadata: {},
    }],
    agent_requests: [{ id: "scan-1", kind: "TIFF_SCAN", payload: {}, status: "taken", taken_by: "agent-1", tries: 1 }],
    tiff_optimization_queue: [{ id: "job-1", status: "processing" }, { id: "job-2", status: "completed" }],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("report-tiff-scan", () => {
  // As the installed agent sends it. The name starts with a space, as on disk.
  const file = {
    relative_path: "art/ sheet.tif",
    filename: " sheet.tif",
    file_size: 12,
    file_modified_at: DATE,
    file_created_at: null,
    compression_type: "none",
  };
  const report = (files: unknown, more = {}) => send("report-tiff-scan", { files, session_id: "scan-1", done: false, ...more });
  const saved = () => state.db.rows("tiff_optimization_queue").filter((row) => row.relative_path);

  it("stores a file exactly as sent", async () => {
    expect(await report([{ ...file, unknown_field: 1 }], { progress: { files_found: 1 } })).toEqual({ status: 200, body: { ok: true, inserted: 1 } });
    expect(saved()).toEqual([expect.objectContaining({ ...file, status: "scanned", scan_session_id: "scan-1" })]);
    expect(saved()[0]).not.toHaveProperty("unknown_field");
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "taken", progress: { files_reported_so_far: 1, progress: { files_found: 1 } } });
  });

  it.each([
    ["no path", { relative_path: undefined }, /relative_path/],
    ["a path outside the folder", { relative_path: "art/../../x.tif" }, /inside the scanned folder/],
    ["no name", { filename: " " }, /filename/],
    ["a negative size", { file_size: -1 }, /file_size/],
    ["a size as text", { file_size: "12" }, /file_size/],
    ["a date that is none", { file_modified_at: "yesterday-ish" }, /file_modified_at/],
  ])("refuses a file with %s, saves none and ends the scan", async (_what, change, reason) => {
    const answer = await report([file, { ...file, ...change }]);
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(answer.body).toEqual({ ok: false, error: expect.stringMatching(reason) });
    expect(saved()).toEqual([]);
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "failed", error: expect.stringContaining("could not be saved") });
  });

  it("refuses an oversized list and progress that is no object", async () => {
    expect((await report(Array(1001).fill(file))).status).toBe(400);
    expect((await report([file], { progress: "half" })).status).toBe(400);
    expect(saved()).toEqual([]);
  });
});

describe("claim-tiff-job", () => {
  const queue = (...rows: Record<string, unknown>[]) => (state.db.tables.tiff_optimization_queue = rows);
  const row = (id: string) => state.db.rows("tiff_optimization_queue").find((r) => r.id === id);

  it("hands out compression first, then a queued delete, and says which it is", async () => {
    const compress = [{ id: "job-1", relative_path: "art/a.tif", mode: "process" }];
    queue({ id: "job-2", relative_path: "art/b.tif", status: "queued_delete", mode: "test" }, { id: "job-3", status: "completed" });
    state.db.rpcs.claim_tiff_jobs = () => compress.splice(0);
    expect((await send("claim-tiff-job", {})).body.jobs).toEqual([expect.objectContaining({ id: "job-1", mode: "process" })]);
    expect(row("job-2")).toMatchObject({ status: "queued_delete" });
    expect((await send("claim-tiff-job", {})).body.jobs).toEqual([expect.objectContaining({ id: "job-2", relative_path: "art/b.tif", mode: "delete" })]);
    expect(row("job-2")).toMatchObject({ status: "processing", claimed_by: "agent-1" });
    expect(await send("claim-tiff-job", {})).toEqual({ status: 200, body: { ok: true, jobs: [] } });
  });

  it("gives the Windows agent nothing and changes nothing", async () => {
    state.db.rows("agent_registrations")[0].agent_type = "windows-render";
    queue({ id: "job-2", status: "queued_delete" }, { id: "job-4", status: "processing", claimed_by: "agent-1" });
    expect(await send("claim-tiff-job", { after_start: true })).toEqual({ status: 200, body: { ok: true, jobs: [] } });
    expect(state.db.writes.filter((w) => w.name !== "agent_registrations")).toEqual([]);
  });

  it("gives an agent its own unfinished job back first, only when it asks", async () => {
    queue({ id: "mine", status: "processing", claimed_by: "agent-1" }, { id: "other", status: "processing", claimed_by: "agent-2" });
    expect((await send("claim-tiff-job", {})).body).toEqual({ ok: true, jobs: [] });
    const reply = (await send("claim-tiff-job", { after_start: true })).body;
    expect(reply).toMatchObject({ interrupted: true, jobs: [{ id: "mine" }] });
    expect(reply.jobs).toHaveLength(1);
    await send("complete-tiff-job", { job_id: "mine", success: false, error: "The agent restarted" });
    expect(row("mine")).toMatchObject({ status: "failed", error_message: "The agent restarted" });
    expect((await send("claim-tiff-job", { after_start: true })).body).toEqual({ ok: true, jobs: [] });
    expect(row("other")).toMatchObject({ status: "processing" });
  });

  it.each([["select"], ["update"]] as const)("reports a failed %s", async (op) => {
    queue({ id: "job-2", status: "queued_delete" });
    state.db.fail(op, "tiff_optimization_queue");
    expect((await send("claim-tiff-job", {})).status).toBe(500);
    expect(row("job-2")).toMatchObject({ status: "queued_delete" });
  });
});

describe("complete-tiff-job", () => {
  const job = () => state.db.rows("tiff_optimization_queue")[0];

  it("stores a finished job as the installed agent sends it", async () => {
    const result = {
      new_file_size: 5,
      new_filename: " sheet.tif",
      new_file_modified_at: DATE,
      new_file_created_at: DATE,
      original_backed_up: true,
      original_deleted: false,
    };
    const answer = await send("complete-tiff-job", { job_id: "job-1", success: true, ...result, mtime_restored: true });
    expect(answer).toEqual({ status: 200, body: { ok: true } });
    expect(job()).toMatchObject({ status: "completed", error_message: null, ...result });
    expect(job()).not.toHaveProperty("mtime_restored");
  });

  it("ends a delete as completed, with the reason when the original was kept", async () => {
    await send("complete-tiff-job", { job_id: "job-1", mode: "delete", success: false, error: "Original kept: it differs" });
    expect(job()).toMatchObject({ status: "completed", error_message: "Original kept: it differs" });
    expect(job()).not.toHaveProperty("original_deleted");
    await send("complete-tiff-job", { job_id: "job-1", mode: "delete", success: true, original_deleted: true });
    expect(job()).toMatchObject({ status: "completed", error_message: null, original_deleted: true });
  });

  it("stores a failed job that carries only an error", async () => {
    expect((await send("complete-tiff-job", { job_id: "job-1", success: false, error: "locked" })).status).toBe(200);
    expect(job()).toMatchObject({ status: "failed", error_message: "locked" });
  });

  it.each([
    ["no job", { job_id: undefined }, /job_id/],
    ["a negative size", { new_file_size: -5 }, /new_file_size/],
    ["a date that is none", { new_file_modified_at: "soon" }, /new_file_modified_at/],
  ])("refuses %s and changes nothing", async (_what, change, reason) => {
    const answer = await send("complete-tiff-job", { job_id: "job-1", success: true, ...change });
    expect(answer.body).toEqual({ ok: false, error: expect.stringMatching(reason) });
    expect(job()).toEqual({ id: "job-1", status: "processing" });
  });
});

describe("complete-tiff-reinspect", () => {
  const job = () => state.db.rows("tiff_optimization_queue")[1];

  it("keeps an unknown creation date as null", async () => {
    const answer = await send("complete-tiff-reinspect", { job_id: "job-2", success: true, new_file_modified_at: DATE, new_file_created_at: null });
    expect(answer).toEqual({ status: 200, body: { ok: true } });
    expect(job()).toMatchObject({ new_file_modified_at: DATE, new_file_created_at: null, error_message: null });
  });

  it("refuses a date that is none", async () => {
    const answer = await send("complete-tiff-reinspect", { job_id: "job-2", success: true, new_file_modified_at: 7 });
    expect(answer.body.error).toMatch(/new_file_modified_at/);
    expect(job()).toEqual({ id: "job-2", status: "completed" });
  });
});
