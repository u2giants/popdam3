import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";

// Good and bad messages of each feature against the real router (#2108).
// The TIFF messages have their own file, agent-tiff-messages.test.ts.
type Json = Record<string, unknown>;
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const KEY = "synthetic-agent-key";
const DATE = "2026-01-02T03:04:05.678Z";

async function send(action: string, body: Json) {
  const response = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

function database(agentType: "bridge" | "windows-render", tables: Record<string, Json[]> = {}): FailingDb {
  return state.db = new FailingDb({
    agent_registrations: [{
      id: "agent-1",
      agent_name: "Synthetic",
      agent_type: agentType,
      agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
      metadata: {},
    }],
    ...tables,
  });
}

/** A request this agent holds. */
const held = (kind: string, more: Json = {}) => ({
  id: "request-1",
  kind,
  payload: {},
  status: "taken",
  taken_by: "agent-1",
  tries: 1,
  lease_ends_at: new Date(Date.now() + 600_000).toISOString(),
  ...more,
});

/** What each named database function was called with. */
function recorded(...names: string[]): Record<string, Json[]> {
  const calls: Record<string, Json[]> = {};
  for (const name of names) {
    calls[name] = [];
    const answer = state.db.rpcs[name];
    state.db.rpcs[name] = (args) => (calls[name].push(structuredClone(args)), answer?.(args) ?? null);
  }
  return calls;
}

async function expectRefused(action: string, body: Json, reason: RegExp) {
  const before = structuredClone(state.db.tables);
  const answer = await send(action, body);
  expect(answer.status).toBeGreaterThanOrEqual(400);
  expect(answer.body).toEqual({ ok: false, error: expect.stringMatching(reason) });
  expect({ ...state.db.tables, agent_registrations: [] }).toEqual({ ...before, agent_registrations: [] });
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  // A crawl report renews its lease: with the date standing still, that changes nothing.
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("style guide crawl", () => {
  // As the bridge sends it. A name of only signs leaves an empty normalized name.
  const file = {
    root_label: "guides",
    relative_path: "licensor/ property/Guide One/ +.pdf",
    directory_path: "licensor/ property/Guide One",
    filename: " +.pdf",
    basename_no_ext: " +",
    file_extension: "pdf",
    property_folder: " property",
    style_guide_folder: "Guide One",
    normalized_name: "",
    normalized_style_guide_folder: "guide_one",
    size_bytes: 10,
    modified_at: DATE,
  };
  const report = (files: unknown, more: Json = {}) => ({ run_id: "run-1", files, done: false, ...more });
  let calls: Record<string, Json[]>;

  beforeEach(() => {
    database("bridge", { agent_requests: [held("STYLE_GUIDE_CRAWL", { progress: { run_id: "run-1" } })] });
    state.db.rpcs.upsert_style_guide_crawl_files = () => [{ id: "00000000-0000-4000-8000-000000000001" }];
    calls = recorded("upsert_style_guide_crawl_files");
  });

  it("stores a file exactly as sent, without the preview and unknown fields", async () => {
    const sent = { ...file, thumbnail_url: null, thumbnail_error: null, unknown_field: 1 };
    expect(await send("complete-style-guide-crawl", report([sent]))).toEqual({ status: 200, body: { ok: true } });
    expect(calls.upsert_style_guide_crawl_files[0].p_rows).toEqual([{ ...file, has_talent_likeness: null }]);
  });

  it("accepts a file in the top folder, with no size and a date too far ahead", async () => {
    const top = {
      ...file,
      relative_path: "a.pdf",
      directory_path: ".",
      property_folder: null,
      style_guide_folder: null,
      normalized_style_guide_folder: null,
      size_bytes: 0,
      modified_at: "2999-01-01T00:00:00.000Z",
    };
    expect((await send("complete-style-guide-crawl", report([top]))).status).toBe(200);
    expect(calls.upsert_style_guide_crawl_files[0].p_rows).toEqual([{ ...top, size_bytes: null, modified_at: null, has_talent_likeness: null }]);
  });

  it.each<[string, unknown, Json, RegExp]>([
    ["a path outside the folder", [file, { ...file, relative_path: "a/../../x.pdf" }], {}, /inside the crawled folder/],
    ["no path", [{ ...file, relative_path: undefined }], {}, /relative_path/],
    ["a negative size", [{ ...file, size_bytes: -1 }], {}, /size_bytes/],
    ["a name that is no text", [{ ...file, filename: 7 }], {}, /filename/],
    ["files that are no list", "all", {}, /files/],
    ["a file that is no object", [null], {}, /files/],
    ["an oversized list", Array(1001).fill(file), {}, /at most 1000/],
    ["a total that is no number", [], { done: true, total_files: "12" }, /total_files/],
    ["no run", [file], { run_id: undefined }, /run_id/],
  ])("refuses %s and stores nothing", async (_what, files, more, reason) => {
    await expectRefused("complete-style-guide-crawl", report(files, more), reason);
    expect(calls.upsert_style_guide_crawl_files).toEqual([]);
  });
});

describe("complete-sg-render", () => {
  beforeEach(() => {
    database("windows-render", {
      style_guide_files: [{ id: "guide-1", thumbnail_url: null }],
      style_guide_render_queue: [{ id: "job-1", style_guide_file_id: "guide-1", status: "claimed" }],
    });
  });

  it("stores the picture", async () => {
    const thumbnail_url = "https://example.test/g.jpg";
    expect(await send("complete-sg-render", { job_id: "job-1", success: true, thumbnail_url })).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("style_guide_files")[0]).toMatchObject({ thumbnail_url, thumbnail_error: null });
  });

  it.each<[string, Json, RegExp]>([
    ["no job", { success: true }, /job_id/],
    ["a picture that is no text", { job_id: "job-1", success: true, thumbnail_url: { a: 1 } }, /thumbnail_url/],
  ])("refuses %s", (_what, body, reason) => expectRefused("complete-sg-render", body, reason));
});

describe("complete-style-guide-pdf-text", () => {
  const read = {
    style_guide_file_id: "guide-1",
    content_identity: "a".repeat(32),
    status: "extracted",
    extraction_method: "pdf_text",
    extracted_text: "text",
    page_count: 3,
    terminal_reason: null,
  };
  const failed = { ...read, status: "failed", extracted_text: null, page_count: null, terminal_reason: "unreadable" };
  let calls: Record<string, Json[]>;

  beforeEach(() => {
    database("windows-render");
    state.db.rpcs.complete_style_guide_pdf_text_v2 = () => true;
    calls = recorded("complete_style_guide_pdf_text_v2");
  });

  it("stores a read and a failed guide", async () => {
    expect(await send("complete-style-guide-pdf-text", { results: [read, failed] })).toEqual({ status: 200, body: { ok: true, accepted: 2, refused: 0 } });
    expect(calls.complete_style_guide_pdf_text_v2).toEqual([
      expect.objectContaining({
        p_style_guide_file_id: "guide-1",
        p_status: "extracted",
        p_method: "pdf_text",
        p_page_count: 3,
        p_text: "text",
        p_reason: null,
      }),
      expect.objectContaining({ p_status: "failed", p_reason: "unreadable" }),
    ]);
  });

  it.each<[string, unknown, RegExp]>([
    ["no results", undefined, /1 to 10/],
    ["too many", Array(11).fill(read), /1 to 10/],
    ["an unknown status", [read, { ...read, status: "maybe" }], /status/],
    ["a failure without a reason", [read, { ...failed, terminal_reason: null }], /terminal_reason/],
    ["a text that is none, after a good one", [read, { ...read, extracted_text: 7 }], /extracted_text/],
    ["a negative page count", [{ ...read, page_count: -1 }], /page_count/],
  ])("refuses %s and stores none", async (_what, results, reason) => {
    await expectRefused("complete-style-guide-pdf-text", { results }, reason);
    expect(calls.complete_style_guide_pdf_text_v2).toEqual([]);
  });
});

// What an agent read in one PDF, as the bridge sends it.
const pdfText = {
  asset_id: "asset-1",
  filename: " Licensing Sheet.pdf",
  relative_path: "Decor/ Licensing Sheet.pdf",
  extraction_method: "pdf_text",
  extracted_text: "Files used: art.ai\n",
  page_count: 2,
  char_count: 19,
  extraction_error: null,
};
const badPdfTexts: Array<[string, unknown, RegExp]> = [
  ["results that are no list", { 0: pdfText }, /results/],
  ["an oversized list", Array(1001).fill(pdfText), /at most 1000/],
  ["no file name, after a good result", [pdfText, { ...pdfText, filename: undefined }], /filename/],
  ["no reading method", [{ ...pdfText, extraction_method: null }], /extraction_method/],
  ["a text that is none", [{ ...pdfText, extracted_text: ["a"] }], /extracted_text/],
  ["a negative page count", [{ ...pdfText, page_count: -1 }], /page_count/],
];

describe("PDF text runs", () => {
  let calls: Record<string, Json[]>;

  beforeEach(() => {
    database("bridge", {
      admin_config: [{ key: "PDF_BACKFILL", value: { status: "running", total: 5 } }],
      assets: [{ id: "asset-1", sku: "ITEM", thumbnail_url: null }],
      sku_files_used: [],
    });
    state.db.rpcs.bulk_insert_pdf_text_samples = (args) => (args.p_rows as Json[]).length;
    state.db.rpcs.count_pdf_backfill_remaining = () => 3;
    calls = recorded("bulk_insert_pdf_text_samples", "admin_config_apply_counters");
  });

  it("stores what was read, exactly as sent", async () => {
    const sent = { ...pdfText, sample_thumbnail_url: null, asset_thumbnail_url: "https://example.test/a.jpg", unknown_field: 1 };
    const failed = { asset_id: null, filename: "b.pdf", relative_path: "b.pdf", extraction_method: "error", extraction_error: "unreadable" };
    expect(await send("complete-pdf-backfill-batch", { results: [sent, failed] })).toEqual({ status: 200, body: { ok: true, remaining: 3 } });
    expect(calls.bulk_insert_pdf_text_samples[0].p_rows).toEqual([
      { ...pdfText, ocr_engine: null, thumbnail_url: null, sampled_at: expect.any(String) },
      { ...failed, extracted_text: null, page_count: null, char_count: 0, ocr_engine: null, thumbnail_url: null, sampled_at: expect.any(String) },
    ]);
    expect(state.db.rows("sku_files_used")).toMatchObject([{ sku: "ITEM", file_name: "art.ai" }]);
    expect(state.db.rows("assets")[0].thumbnail_url).toBe("https://example.test/a.jpg");
  });

  it.each(badPdfTexts)("refuses %s and stores nothing", async (_what, results, reason) => {
    await expectRefused("complete-pdf-backfill-batch", { results }, reason);
    expect(calls).toEqual({ bulk_insert_pdf_text_samples: [], admin_config_apply_counters: [] });
  });

  it("records progress, and refuses a count that is none", async () => {
    const progress = { processed: 1, total: 5, current_file: "a.pdf", current_step: null };
    expect(await send("pdf-backfill-progress", progress)).toEqual({ status: 200, body: { ok: true } });
    expect(calls.admin_config_apply_counters[0].p_set).toMatchObject({ live_processed: 1, live_total: 5, live_remaining: 4, live_current_file: "a.pdf" });
    await expectRefused("pdf-backfill-progress", { ...progress, processed: "1" }, /processed/);
    expect(calls.admin_config_apply_counters).toHaveLength(1);
  });
});

describe("PDF text sample", () => {
  const asked = { payload: { assets: [{ id: "asset-1", filename: pdfText.filename }] } };
  let calls: Record<string, Json[]>;

  beforeEach(() => {
    database("bridge", { agent_requests: [held("PDF_TEXT_SAMPLE", asked)] });
    calls = recorded("bulk_insert_pdf_text_samples");
  });

  it("stores what was read, exactly as sent", async () => {
    const sent = { ...pdfText, ocr_engine: "tesseract", thumbnail_url: "https://example.test/a.jpg", skip_reason: "none" };
    expect(await send("complete-pdf-text-sample", { results: [sent] })).toEqual({ status: 200, body: { ok: true } });
    expect(calls.bulk_insert_pdf_text_samples[0].p_rows).toEqual([{ ...pdfText, ocr_engine: "tesseract", thumbnail_url: "https://example.test/a.jpg" }]);
    expect(state.db.rows("agent_requests")[0].status).toBe("done");
  });

  it.each(badPdfTexts)("refuses %s and stores nothing", async (_what, results, reason) => {
    await expectRefused("complete-pdf-text-sample", { results }, reason);
    expect(calls.bulk_insert_pdf_text_samples).toEqual([]);
  });

  it("records progress, and refuses a list that is none", async () => {
    const file_results = [{ filename: pdfText.filename, status: "ok" }];
    const progress = { processed: 1, total: 1, current_file: null, current_step: "reading", file_results };
    expect(await send("pdf-text-sample-progress", progress)).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("agent_requests")[0].progress).toMatchObject(progress);
    await expectRefused("pdf-text-sample-progress", { ...progress, file_results: "all" }, /file_results/);
    await expectRefused("pdf-text-sample-progress", { ...progress, total: -1 }, /total/);
  });
});

describe("transcribe-pdf-page", () => {
  it.each<[string, Json, RegExp]>([
    ["no file", { image_base64: "AAAA", model: "m" }, /asset_id/],
    ["no picture", { asset_id: "00000000-0000-4000-8000-000000000001", model: "m" }, /./],
  ])("refuses %s", (_what, body, reason) => {
    database("bridge");
    return expectRefused("transcribe-pdf-page", body, reason);
  });
});
