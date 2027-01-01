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

async function expectRefused(action: string, body: Json, reason: RegExp, status = 400) {
  const before = structuredClone(state.db.tables);
  const answer = await send(action, body);
  expect(answer.status).toBe(status);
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

  it("skips null and unsupported extensions while storing supported files", async () => {
    const files = [file, { ...file, file_extension: null }, { ...file, file_extension: "zip" }];
    expect((await send("complete-style-guide-crawl", report(files))).status).toBe(200);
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
    ["a missing extension", [file, { ...file, file_extension: undefined }], {}, /file_extension/],
    ["a numeric extension", [file, { ...file, file_extension: 7 }], {}, /file_extension/],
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

describe("clean-up scans", () => {
  const file = { asset_id: "asset-1", relative_path: "Decor/ a.ai" };

  it("ends an Illustrator scan with what was found", async () => {
    database("bridge", {
      agent_requests: [
        held("AI_SENTINEL_SCAN", {
          payload: { batch: [{ id: "asset-1" }, { id: "asset-2" }], total_ai: 2, batch_size: 50, last_id: "asset-2", found: 0, processed: 0 },
        }),
      ],
    });
    const calls = recorded("bulk_insert_pdf_text_samples");
    const results = [{ ...file, filename: " a.ai", is_sentinel: true }, { ...file, asset_id: "asset-2", filename: "b.ai", is_sentinel: false }];
    for (const bad of [{ ...results[1], is_sentinel: "false" }, { ...results[1], filename: undefined }]) {
      await expectRefused("complete-ai-sentinel-scan", { results: [results[0], bad] }, /is_sentinel|filename/);
    }
    expect(calls.bulk_insert_pdf_text_samples).toEqual([]);
    expect(await send("complete-ai-sentinel-scan", { results })).toEqual({ status: 200, body: { ok: true, found: 1, processed: 2 } });
    expect(calls.bulk_insert_pdf_text_samples[0].p_rows).toMatchObject([{ asset_id: "asset-1", filename: " a.ai", relative_path: file.relative_path }]);
  });

  it("ends a clean-up of blank pictures", async () => {
    database("bridge", {
      agent_requests: [held("BLANK_THUMB_CLEANUP", { payload: { batch: [{ id: "asset-1" }], total: 1, last_id: "asset-1", processed: 0, cleaned: 0 } })],
      assets: [{ id: "asset-1", thumbnail_url: "https://example.test/a.jpg" }],
      scanner_ai_ignores: [],
    });
    const result = { ...file, thumbnail_url: "https://example.test/a.jpg", file_type: "ai", is_blank: true };
    await expectRefused("complete-blank-thumb-cleanup", { results: [{ ...result, is_blank: 1 }] }, /is_blank/);
    await expectRefused("complete-blank-thumb-cleanup", { results: [{ ...result, asset_id: null }] }, /asset_id/);
    expect(await send("complete-blank-thumb-cleanup", { results: [result] })).toEqual({ status: 200, body: { ok: true, processed: 1, cleaned: 1 } });
    expect(state.db.rows("assets")[0]).toMatchObject({ thumbnail_url: null, thumbnail_error: "blank_render" });
    expect(state.db.rows("scanner_ai_ignores")).toMatchObject([{ relative_path: file.relative_path, reason: "blank_render" }]);
  });

  it("marks a file to be ignored, for a known reason only", async () => {
    database("bridge", { scanner_ai_ignores: [] });
    const message = { relative_path: file.relative_path, reason: "blank_render" };
    await expectRefused("mark-ai-ignored", { ...message, reason: "other" }, /reason must be one of/);
    await expectRefused("mark-ai-ignored", { reason: "blank_render" }, /relative_path and reason required/);
    expect(await send("mark-ai-ignored", message)).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("scanner_ai_ignores")).toMatchObject([message]);
  });
});

describe("compatibility audit", () => {
  const picture = (id: string) => ({ id, relative_path: `Decor/${id}.ai`, thumbnail_url: `https://example.test/${id}.jpg` });

  it("offers files, and refuses a position that is none", async () => {
    database("windows-render", { assets: [{ ...picture("asset-1"), file_type: "ai", is_deleted: false }] });
    const answer = await send("get-compat-audit-batch", { after_id: null });
    expect(answer).toMatchObject({ status: 200, body: { ok: true, batch_size: 200, assets: [picture("asset-1")] } });
    await expectRefused("get-compat-audit-batch", { after_id: 7 }, /after_id/);
    await expectRefused("get-compat-audit-batch", { offset: -1 }, /offset/);
  });

  it("clears the pictures named, and nothing when one name is wrong", async () => {
    database("windows-render", { assets: [picture("asset-1"), picture("asset-2")] });
    await expectRefused("clear-compat-thumbnails", { asset_ids: ["asset-1", 7] }, /asset_ids/);
    await expectRefused("clear-compat-thumbnails", { asset_ids: "asset-1" }, /asset_ids/);
    expect(await send("clear-compat-thumbnails", { asset_ids: ["asset-1"] })).toEqual({ status: 200, body: { ok: true, cleared: 1 } });
    expect(state.db.rows("assets").map((asset) => asset.thumbnail_error)).toEqual(["no_pdf_compat", undefined]);
  });

  it("keeps a preview of any length", async () => {
    database("windows-render", { agent_requests: [held("COMPAT_AUDIT_PREVIEW")] });
    const flagged = Array.from({ length: 1500 }, (_, n) => picture(`asset-${n}`));
    await expectRefused("update-compat-audit-preview", { scanned: 1, flagged: ["asset-1"] }, /flagged/);
    await expectRefused("complete-compat-audit-preview", { scanned: "1", flagged }, /scanned/);
    expect(await send("update-compat-audit-preview", { scanned: 1, flagged: flagged.slice(0, 1) })).toEqual({ status: 200, body: { ok: true } });
    expect(await send("complete-compat-audit-preview", { scanned: 2000, flagged })).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { scanned: 2000, flagged } });
  });

  it("ends the audit", async () => {
    database("windows-render", { agent_requests: [held("COMPAT_AUDIT")] });
    await expectRefused("complete-compat-audit", { scanned: 2, cleared: -1 }, /cleared/);
    expect(await send("complete-compat-audit", { scanned: 2, cleared: 1 })).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { scanned: 2, cleared: 1 } });
  });
});

describe("check-in receipts", () => {
  const verified = { checkout_id: "checkout-1", outcome: "verified", final_hash: "hash-new", final_size: 10 };

  beforeEach(() => {
    database("bridge", {
      asset_checkouts: [{ id: "checkout-1", asset_id: "asset-1", status: "verifying", source_provider: "seafile", verify_attempts: 0 }],
      assets: [{ id: "asset-1", quick_hash: "hash-old", file_size: 5 }],
    });
  });

  it("offers the check-ins that wait", async () => {
    const answer = await send("claim-checkin-verifications", { limit: 10 });
    expect(answer).toMatchObject({ status: 200, body: { ok: true, items: [{ checkout_id: "checkout-1", verify_attempts: 0, resolve_due: false }] } });
  });

  it("ends a confirmed check-in", async () => {
    expect(await send("report-checkin-verification", verified)).toEqual({ status: 200, body: { ok: true, checkout_id: "checkout-1", status: "complete" } });
    expect(state.db.rows("assets")[0]).toMatchObject({ quick_hash: "hash-new", file_size: 10 });
  });

  it.each(["foreign", "constructor"])("releases a check-in with the file state %s", async (disk_state) => {
    const answer = await send("report-checkin-verification", { checkout_id: "checkout-1", outcome: "resolved", disk_state });
    const resolution = disk_state === "foreign" ? "foreign" : "unknown";
    expect(answer).toEqual({ status: 200, body: { ok: true, checkout_id: "checkout-1", status: "error", resolution } });
    expect(state.db.rows("asset_checkouts")[0]).toMatchObject({ resolution: `unverified_released_${resolution}`, error_message: expect.any(String) });
  });

  it.each<[string, Json, RegExp]>([
    ["no check-in", { checkout_id: undefined }, /checkout_id/],
    ["an unknown outcome", { outcome: "maybe" }, /outcome/],
    ["a size that is none", { final_size: "10" }, /final_size/],
    ["a hash that is no text", { final_hash: 7 }, /final_hash/],
  ])("refuses %s", (_what, more, reason) => expectRefused("report-checkin-verification", { ...verified, ...more }, reason));
});

describe("files on the file server", () => {
  const file = { relative_path: "Decor/ a.psd", modified_at: DATE, file_size: 10 };

  beforeEach(() => {
    database("bridge", {
      admin_config: [],
      assets: [{ id: "asset-1", ...file, relative_path: "Decor/known.psd", filename: "known.psd", quick_hash: "hash", is_deleted: false, thumbnail_url: null }],
    });
  });

  it("answers the change check, for names exactly as sent", async () => {
    const answer = await send("check-changed", {
      files: [file, { ...file, relative_path: "Decor/known.psd", hires_backfill_eligible: false, unknown_field: 1 }],
    });
    expect(answer).toEqual({
      status: 200,
      body: {
        ok: true,
        changed: [file.relative_path],
        old_sheets: [],
        needs_thumbnail: [],
        existing_content_identities: [{ relative_path: "Decor/known.psd", filename: "known.psd", quick_hash: "hash" }],
        existing_thumbnails: [],
      },
    });
  });

  it.each<[string, unknown, RegExp]>([
    ["no files", undefined, /non-empty/],
    ["too many files", Array(501).fill(file), /at most 500/],
    ["a file without a path", [file, { ...file, relative_path: null }], /relative_path/],
    ["a file without a date", [{ ...file, modified_at: undefined }], /modified_at/],
    ["a size that is none", [{ ...file, file_size: "10" }], /file_size/],
  ])("refuses a change check with %s", (_what, files, reason) => expectRefused("check-changed", { files }, reason));

  it("lists the stored files, and refuses a position that is none", async () => {
    const answer = await send("list-live-asset-paths", { after_id: null });
    expect(answer).toMatchObject({ status: 200, body: { ok: true, assets: [{ id: "asset-1", relative_path: "Decor/known.psd" }], next_after_id: null } });
    await expectRefused("list-live-asset-paths", { after_id: 1 }, /after_id/);
  });

  it("stores the picture of a second page", async () => {
    const pdf_page2_url = "https://example.test/2.jpg";
    await expectRefused("update-asset", { asset_id: "asset-1", pdf_page2_url: 2 }, /pdf_page2_url/);
    await expectRefused("update-asset", { asset_id: "asset-1", relative_path: "other" }, /No valid fields/);
    expect(await send("update-asset", { asset_id: "asset-1", pdf_page2_url })).toEqual({ status: 200, body: { ok: true, asset_id: "asset-1" } });
    expect(state.db.rows("assets")[0]).toMatchObject({ pdf_page2_url, relative_path: "Decor/known.psd" });
  });

  it("keeps a record whose copy is not known", async () => {
    const message = { asset_id: "asset-1", surviving_asset_id: "asset-2", confirmed_absent_path: "Decor/known.psd" };
    expect(await send("retire-stale-asset", message)).toEqual({ status: 200, body: { ok: true, retired: false, reason: "not_found" } });
    await expectRefused("retire-stale-asset", { ...message, confirmed_absent_path: undefined }, /confirmed_absent_path/);
  });

  it("refuses missing files without a path", () => expectRefused("retire-missing-assets", { assets: [{ asset_id: "asset-1" }] }, /confirmed_absent_path/));

  const taken = { ...file, filename: " a.psd", file_type: "psd", quick_hash: "hash-2", quick_hash_version: 2, nas_ino: "12345678901234567890" };

  it("leaves out a system file", async () => {
    const junk = { ...taken, relative_path: "Decor/._a.psd", filename: "._a.psd" };
    expect(await send("ingest", junk)).toEqual({ status: 200, body: { ok: true, action: "skipped", reason: "junk file" } });
  });

  it.each<[string, Json, RegExp]>([
    ["no name", { filename: null }, /filename/],
    ["no hash", { quick_hash: undefined }, /quick_hash/],
    ["an unknown type", { file_type: "gif" }, /file_type/],
    ["a width that is none", { width: "800" }, /width/],
    ["an empty part in its path", { relative_path: "Decor//a.psd" }, /relative_path/],
  ])("refuses a file with %s", (_what, more, reason) => expectRefused("ingest", { ...taken, ...more }, reason));
});

describe("product previews", () => {
  beforeEach(() => {
    database("windows-render", {
      assets: [{ id: "asset-1", relative_path: "Decor/a.psd", filename: "a.psd", file_type: "psd", thumbnail_url: null }],
      render_queue: [],
    });
    state.db.rpcs.claim_render_jobs = () => [{ id: "job-1", asset_id: "asset-1", attempts: 1, lease_expires_at: DATE }];
  });

  it("puts a file in the queue once", async () => {
    const answer = await send("queue-render", { asset_id: "asset-1", reason: "no_pdf_compat" });
    expect(answer).toEqual({ status: 200, body: { ok: true, job_id: state.db.rows("render_queue")[0].id } });
    await expectRefused("queue-render", { asset_id: null }, /asset_id/);
  });

  it("hands out jobs, and refuses a number that is none", async () => {
    const calls = recorded("claim_render_jobs");
    const job = { job_id: "job-1", asset_id: "asset-1", relative_path: "Decor/a.psd", file_type: "psd", filename: "a.psd", attempts: 1 };
    expect(await send("claim-render", { agent_id: "agent-1", batch_size: 50 })).toMatchObject({ status: 200, body: { ok: true, job, jobs: [job] } });
    expect(calls.claim_render_jobs).toMatchObject([{ p_agent_id: "agent-1", p_batch_size: 5 }]);
    await expectRefused("claim-render", { batch_size: "2" }, /batch_size/);
    expect(calls.claim_render_jobs).toHaveLength(1);
  });

  it.each<[string, Json, RegExp]>([
    ["no job", { success: true }, /job_id/],
    ["a picture that is no text", { job_id: "job-1", success: true, thumbnail_url: 7 }, /thumbnail_url/],
  ])("refuses a result with %s", (_what, body, reason) => expectRefused("complete-render", body, reason));
});

describe("the scan and the folder checks", () => {
  const report = { session_id: "scan-1", status: "running", counters: { files_checked: 3 }, current_path: "Decor/a", skipped_dirs: ["Decor/ b"] };

  it("saves the progress of a scan, and says when it did not", async () => {
    database("bridge", { admin_config: [], agent_requests: [] });
    expect(await send("scan-progress", report)).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("admin_config")[0].value).toMatchObject(report);
    expect(await send("scan-progress", report)).toEqual({ status: 200, body: { ok: true, skipped: "saved_recently" } });
  });

  it.each<[string, Json, RegExp]>([
    ["no scan", { session_id: undefined }, /session_id/],
    ["counters that are none", { counters: [3] }, /counters/],
    ["folders that are no texts", { skipped_dirs: [{}] }, /skipped_dirs/],
  ])("refuses progress with %s", (_what, more, reason) => {
    database("bridge", { admin_config: [], agent_requests: [] });
    return expectRefused("scan-progress", { ...report, ...more }, reason);
  });

  it("stores the answer to a folder check", async () => {
    database("bridge", { agent_requests: [held("PATH_TEST")] });
    const results = { mount_root_valid: true, scan_root_results: [{ path: "/mnt/a", valid: true, file_count: 2 }] };
    await expectRefused("report-path-test", { request_id: "request-1", results: "good" }, /results/);
    await expectRefused("report-path-test", { results }, /request_id/);
    expect(await send("report-path-test", { request_id: "request-1", results })).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: results });
  });

  it("stores a folder of any size", async () => {
    database("bridge", { agent_requests: [held("DIR_BROWSE")] });
    const entries = Array.from({ length: 1200 }, (_, n) => ({ name: ` ${n}`, is_dir: true }));
    await expectRefused("report-dir-browse", { request_id: "request-1", path: "" }, /entries/);
    await expectRefused("report-dir-browse", { request_id: "request-1", path: "", entries: ["a"] }, /entries/);
    expect(await send("report-dir-browse", { request_id: "request-1", path: "", entries })).toEqual({ status: 200, body: { ok: true, stored: true } });
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { path: "", entries } });
  });
});

describe("images next to a file, and file hygiene", () => {
  it("stores the images found", async () => {
    database("bridge", { agent_requests: [held("SIBLING_SCAN")] });
    const images = [{ filename: " a.png", relative_path: "Decor/ a.png", file_size: 3 }];
    const message = { request_id: "request-1", status: "completed", images };
    await expectRefused("complete-sibling-scan", { ...message, images: [" a.png"] }, /images/);
    await expectRefused("complete-sibling-scan", { ...message, status: undefined }, /status/);
    expect(await send("complete-sibling-scan", message)).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { images } });
  });

  const finding = { relative_path: "Decor/ a.ai", filename: " a.ai", check_type: "ai_embedded_raster", severity: "critical", details: { embedded_count: 1 } };

  it("stores the findings of a scan", async () => {
    database("windows-render", { agent_requests: [held("HYGIENE_SCAN")], hygiene_findings: [] });
    const message = { findings: [finding], session_id: "request-1", done: false, progress: { files_checked: 5 } };
    expect(await send("report-hygiene-findings", message)).toEqual({ status: 200, body: { ok: true, inserted: 1, cancelled: false } });
    expect(state.db.rows("hygiene_findings")).toMatchObject([{
      ...finding,
      asset_id: null,
      status: "open",
      scan_session_id: "request-1",
      found_by_agent: null,
    }]);
  });

  it.each<[string, Json, RegExp]>([
    ["no findings", { findings: undefined }, /findings must be an array/],
    ["a finding without a path, after a good one", { findings: [finding, { ...finding, relative_path: 1 }] }, /relative_path/],
    ["details that are none", { findings: [{ ...finding, details: "big" }] }, /details/],
    ["progress that is none", { findings: [], progress: 5 }, /progress/],
  ])("refuses a report with %s", (_what, body, reason) => {
    database("windows-render", { agent_requests: [held("HYGIENE_SCAN")], hygiene_findings: [] });
    return expectRefused("report-hygiene-findings", { session_id: "request-1", ...body }, reason);
  });
});

describe("pairing and updates", () => {
  it("refreshes the record of a paired agent", async () => {
    database("bridge");
    const message = { agent_name: "Synthetic", agent_type: "bridge", agent_key: KEY };
    await expectRefused("register", { ...message, agent_type: "other" }, /agent_type/);
    await expectRefused("register", { ...message, agent_name: "" }, /agent_name/);
    expect(await send("register", message)).toEqual({ status: 200, body: { ok: true, agent_id: "agent-1" } });
  });

  it("pairs with a code once", async () => {
    const expires_at = new Date(Date.now() + 60_000).toISOString();
    database("bridge", { agent_pairings: [{ id: "pairing-1", pairing_code: "synthetic", agent_type: "windows-render", status: "pending", expires_at }] });
    const message = { pairing_code: "synthetic", agent_name: "Second" };
    await expectRefused("pair", { ...message, pairing_code: 7 }, /pairing_code/);
    const answer = await send("pair", message);
    expect(answer).toEqual({
      status: 200,
      body: { ok: true, agent_id: expect.any(String), agent_key: expect.any(String), agent_type: "windows-render" },
    });
    expect((await send("pair", message)).status).toBe(401);
  });

  it("stores the state of an update, and names the newest build", async () => {
    database("windows-render", { admin_config: [] });
    const message = { status: "completed", old_version: "1.0.0", new_version: "1.0.1", error: null };
    await expectRefused("report-update-status", { ...message, status: "maybe" }, /status/);
    await expectRefused("get-latest-build", { agent_type: 1 }, /agent_type/);
    expect(await send("report-update-status", message)).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("admin_config")[0].value).toMatchObject({ status: "completed", new_version: "1.0.1", agent_id: "agent-1" });
    expect(await send("get-latest-build", { agent_type: "windows-render" })).toMatchObject({ status: 200, body: { ok: true, latest_version: "0.0.0" } });
  });
});

// heartbeat-reply.test.ts has the good check-ins, with the full reply to each.
describe("a check-in that is wrong", () => {
  it.each<[string, Json, RegExp]>([
    ["counters", { counters: 5 }, /counters/],
    ["a version", { version_info: "1.0.0" }, /version_info/],
    ["health", { health: [true] }, /health/],
    ["checks", { diagnostics: "good" }, /diagnostics/],
    ["a log", { log_tail: "line" }, /log_tail/],
    ["an error", { last_error: { a: 1 } }, /last_error/],
  ])("is refused for %s that is none", (_what, body, reason) => {
    database("windows-render", { admin_config: [] });
    return expectRefused("heartbeat", { counters: { files: 1 }, ...body }, reason);
  });
});

describe("older copies of a file", () => {
  it.each<[string, string, Json]>([
    ["report-snapshot-versions", "SNAPSHOT_VERSIONS", { ok: true, versions: [{ snapshot: "s" }], truncated: false }],
    ["report-snapshot-restore", "SNAPSHOT_RESTORE", { ok: true, restored_relative_path: "Decor/ a.ai", size: 3 }],
  ])("%s stores the answer", async (action, kind, result) => {
    database("bridge", { agent_requests: [held(kind)] });
    expect((await send(action, result)).body).toEqual({ error: "Missing request_id" });
    expect(state.db.rows("agent_requests")[0].status).toBe("taken");
    expect(await send(action, { request_id: "request-1", ...result })).toEqual({ status: 200, body: { ok: true } });
    expect(state.db.rows("agent_requests")[0]).toMatchObject({ status: "done", result });
  });
});

describe("factory approval forms", () => {
  it("stores what was read, and leaves out a date that is none", async () => {
    database("windows-render");
    const calls = recorded("record_factory_approval_form_ocr");
    const message = { form_id: "form-1", ocr_text: "text", name: "Synthetic", number: "12", expires_on: "2026-02-31", aliases: ["Other"] };
    await expectRefused("complete-factory-approval-form", { ...message, form_id: 7 }, /form_id required/);
    expect(await send("complete-factory-approval-form", message)).toEqual({ status: 200, body: { ok: true } });
    expect(calls.record_factory_approval_form_ocr).toMatchObject([{ p_form_id: "form-1", p_name: "Synthetic", p_expires_on: null, p_aliases: ["Other"] }]);
  });

  it("offers forms to the Windows agent only", async () => {
    database("windows-render");
    state.db.rpcs.claim_factory_approval_form_ocr = () => [];
    expect(await send("claim-factory-approval-forms", { limit: 5 })).toEqual({ status: 200, body: { ok: true, forms: [] } });
    database("bridge");
    await expectRefused("claim-factory-approval-forms", { limit: 5 }, /Windows render agent only/, 403);
  });
});
