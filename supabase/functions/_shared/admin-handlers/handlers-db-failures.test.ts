import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FailingDb } from "../failing-db-harness.ts";

// The remaining Settings handlers, with a database that can fail (#2054).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb }));
vi.mock("../service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("../http-server.ts", () => ({ serve: vi.fn() }));
vi.mock("../style-group-counts-refresh.ts", () => ({ refreshStyleGroupCounts: () => Promise.resolve({ ok: true }) }));

import { handleReportTiffScan } from "../agent-handlers/tiff.ts";
import { requireBridgeLatest } from "../bridge-version.ts";
import { getCachedConfig } from "../metadata-derivation.ts";
import { lookupSavedBy } from "../saved-by.ts";
import { getSnapshotResult, requestSnapshotVersions } from "../snapshot-requests.ts";
import { handleDeleteAiPdfDuplicates } from "./ai-duplicate-handlers.ts";
import {
  handleGetAiSentinelStatus,
  handleGetBlankThumbCleanupStatus,
  handleRunAiSentinelCleanup,
  handleTriggerAiSentinelScan,
  handleTriggerBlankThumbCleanup,
} from "./ai-sentinel-handlers.ts";
import { handleCountUntaggedAssets } from "./ai-tagging-handlers.ts";
import { handleGetDirBrowseResult } from "./dir-browse-handlers.ts";
import { handleErpEnrichmentStats, handleErpReviewQueue } from "./erp-browse-handlers.ts";
import { handleListHygieneFindings, handleTriggerHygieneScan } from "./hygiene-handlers.ts";
import { handleCancelScanRequest } from "./scan-request-handlers.ts";
import { handlePurgeOldAssets } from "./purge-handlers.ts";
import { handleGetSiblingScanByFolder, handleIngestSiblingImages } from "./sibling-scan-handlers.ts";
import { handleClearTiffScan, handleListTiffFiles } from "./tiff-handlers.ts";

const database = (tables: Record<string, Record<string, unknown>[]> = {}) => state.db = new FailingDb(tables);
const PHRASE = "This is an Adobe® Illustrator® File that was saved without PDF Content.";
const ASSET_ID = "00000000-0000-4000-8000-000000000001";
const bridge = { id: "agent-1", agent_type: "bridge", metadata: { version_info: { version: "1.0.0" } } };

/** A failure reaches the caller as an error answer, or as a throw that the router turns into one. */
async function answersFailure(run: () => Promise<Response | null>) {
  let message: string;
  try {
    const response = await run();
    expect(response?.status).toBe(500);
    message = JSON.stringify(await response!.json());
  } catch (e) {
    if ((e as { matcherResult?: unknown }).matcherResult) throw e;
    message = (e as Error).message;
  }
  expect(message).toMatch(/^Could not (read|save) /);
  expect(message).not.toContain("secret-row");
}

beforeEach(() => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("a failed read or write is reported", () => {
  const cases: Array<[string, "select" | "upsert" | "delete", string, () => Promise<Response | null>]> = [
    ["blank thumbnail status", "select", "agent_requests", () => handleGetBlankThumbCleanupStatus()],
    ["blank thumbnail start", "select", "assets", () => handleTriggerBlankThumbCleanup()],
    ["blank thumbnail start, saving", "rpc", "enqueue_agent_request", () => handleTriggerBlankThumbCleanup()],
    ["sentinel scan start, saving", "rpc", "enqueue_agent_request", () => handleTriggerAiSentinelScan({})],
    ["sentinel scan start, bridge", "select", "agent_registrations", () => handleTriggerAiSentinelScan({})],
    ["untagged count", "select", "assets", () => handleCountUntaggedAssets()],
    ["folder list", "select", "agent_requests", () => handleGetDirBrowseResult({})],
    ["item statistics", "select", "product_category_predictions", () => handleErpEnrichmentStats()],
    ["hygiene start", "rpc", "enqueue_agent_request", () => handleTriggerHygieneScan({}, "user-1")],
    ["scan stop", "select", "agent_requests", () => handleCancelScanRequest({ kind: "HYGIENE_SCAN" })],
    ["folder scan result", "select", "agent_requests", () => handleGetSiblingScanByFolder({ folder_path: "folder" })],
    ["TIFF clear", "select", "agent_requests", () => handleClearTiffScan()],
  ];
  it.each(cases)("%s", async (_name, op, table, run) => {
    database({ agent_registrations: [bridge], assets: [{ id: ASSET_ID, file_type: "ai", is_deleted: false, thumbnail_url: "https://example.test/t.jpg" }] })
      .fail(op, table);
    await answersFailure(run);
  });

  it("does not say there is no scan to stop when the scan could not be read", async () => {
    const db = database({ agent_requests: [{ id: "scan-1", kind: "HYGIENE_SCAN", status: "taken", finished_at: null }] });
    expect(await (await handleCancelScanRequest({ kind: "HYGIENE_SCAN" })).json()).toEqual({ ok: true, cancelled: true });
    expect(db.rows("agent_requests")[0].status).toBe("cancelled");
  });

  it("does not show a failed count as zero", async () => {
    database().fail("select", "hygiene_findings", "resolved");
    await answersFailure(() => handleListHygieneFindings({}));
    database().fail("select", "tiff_optimization_queue", "failed");
    await answersFailure(() => handleListTiffFiles({}));
    database().fail("select", "product_category_predictions", "rejected");
    await answersFailure(() => handleErpReviewQueue({}));
  });
});

describe("requireBridgeLatest", () => {
  it("does not say no bridge is registered, or let an old one through, when a lookup fails", async () => {
    database({ agent_registrations: [bridge], admin_config: [{ key: "BRIDGE_LATEST_BUILD", value: { version: "2.0.0" } }] });
    expect((await requireBridgeLatest())?.status).toBe(409);
    state.db.fail("select", "admin_config");
    await answersFailure(() => requireBridgeLatest());
  });
});

describe("deleting .ai duplicates", () => {
  const tables = () => ({
    assets: [
      { id: ASSET_ID, is_deleted: false, thumbnail_url: null, style_group_id: "group-1" },
      { id: "sibling", is_deleted: false, thumbnail_url: null, style_group_id: "group-1" },
      { id: "only", is_deleted: false, thumbnail_url: null, style_group_id: "group-2" },
    ],
    style_groups: [{ id: "group-1" }, { id: "group-2" }],
  });
  const duplicates = (db: FailingDb) => {
    db.rpcs.find_ai_pdf_duplicates = () => db.rows("assets").filter((a) => ["only", ASSET_ID].includes(a.id as string) && !a.is_deleted);
    return db;
  };

  it("removes only the groups that are really empty", async () => {
    const db = duplicates(database(tables()));
    expect((await handleDeleteAiPdfDuplicates()).status).toBe(200);
    expect(db.rows("style_groups")).toEqual([{ id: "group-1" }]);
  });

  it("removes no group when it cannot see which are empty", async () => {
    const db = duplicates(database(tables())).fail("select", "assets");
    await handleDeleteAiPdfDuplicates();
    expect(db.rows("style_groups")).toHaveLength(2);
  });

  it("deletes nothing when the storage settings cannot be read", async () => {
    const db = duplicates(database(tables())).fail("select", "admin_config");
    await answersFailure(() => handleDeleteAiPdfDuplicates());
    expect(db.rows("assets").every((a) => !a.is_deleted)).toBe(true);
  });
});

describe("sentinel clean-up", () => {
  const tables = () => ({
    pdf_text_samples: [{ asset_id: ASSET_ID, extracted_text: PHRASE }],
    assets: [{
      id: ASSET_ID,
      filename: "art.ai",
      relative_path: "folder/art.ai",
      file_type: "ai",
      is_deleted: false,
      thumbnail_url: null,
      style_group_id: null,
    }],
  });

  it.each([["upsert", "scanner_ai_ignores"], ["rpc", "enqueue_agent_request"], ["insert", "ai_sentinel_cleanup_log"], ["update", "assets"]] as const)(
    "finishes on a repeat after a failed %s on %s",
    async (op, table) => {
      const db = database(tables()).fail(op, table);
      const failed = await handleRunAiSentinelCleanup({}).then((r) => r.status, () => 500);
      expect(failed).toBe(500);
      expect(db.rows("assets")[0].is_deleted).toBe(false);
      db.recover();
      expect(await (await handleRunAiSentinelCleanup({})).json()).toMatchObject({ ok: true, processed: 1 });
      expect(db.rows("assets")[0].is_deleted).toBe(true);
      expect(db.rows("scanner_ai_ignores")).toHaveLength(1);
      expect(db.rows("ai_sentinel_cleanup_log")).toHaveLength(1);
    },
  );

  it("does not say everything is cleaned up when a lookup fails", async () => {
    database(tables()).fail("select", "assets");
    await answersFailure(() => handleRunAiSentinelCleanup({}));
  });

  it("does not show an empty list when the waiting files cannot be read", async () => {
    database(tables()).fail("select", "pdf_text_samples");
    expect((await handleGetAiSentinelStatus()).status).toBe(500);
  });
});

const TIFF_FACTS = { file_size: 1, file_modified_at: "2026-01-02T03:04:05.678Z" };

describe("report-tiff-scan", () => {
  const scan = { id: "scan-1", kind: "TIFF_SCAN", status: "taken", taken_by: "agent-1", tries: 1 };
  const report = { session_id: "scan-1", done: true, files: [{ relative_path: "folder/a.tif", filename: "a.tif", ...TIFF_FACTS }] };

  it("ends the scan as failed when files could not be saved", async () => {
    const db = database({ agent_requests: [scan] }).fail("upsert", "tiff_optimization_queue");
    await answersFailure(() => handleReportTiffScan(report, "agent-1"));
    expect(db.rows("agent_requests")[0]).toMatchObject({ status: "failed" });
  });

  it("completes a normal scan", async () => {
    const db = database({ agent_requests: [scan] });
    expect((await handleReportTiffScan(report, "agent-1")).status).toBe(200);
    expect(db.rows("agent_requests")[0]).toMatchObject({ status: "done", result: { total_files: 1 } });
  });
});

it("clearing a TIFF scan keeps the record of replaced files, also after a rescan (#2318)", async () => {
  const row = (name: string, more: Record<string, unknown>) => ({ id: name, relative_path: `folder/${name}`, filename: name, new_file_size: null, ...more });
  const db = database({
    agent_requests: [{ id: "scan-2", kind: "TIFF_SCAN", status: "taken", taken_by: "agent-1", tries: 1 }],
    tiff_optimization_queue: [
      row("scanned.tif", { status: "scanned" }),
      row("left-alone.tif", { status: "failed", processed_at: "2026-12-24" }),
      row("queued.tif", { status: "queued_process" }),
      row("running.tif", { status: "processing" }),
      row("replaced.tif", { status: "completed", new_file_size: 10, original_deleted: true }),
    ],
  });
  const report = (filename: string) =>
    handleReportTiffScan({ session_id: "scan-2", files: [{ relative_path: `folder/${filename}`, filename, ...TIFF_FACTS }] }, "agent-1");
  expect((await report("replaced.tif")).status).toBe(200);
  expect((await handleClearTiffScan()).status).toBe(200);
  expect((await report("late.tif")).status).toBe(409);
  expect(db.rows("tiff_optimization_queue").map((r) => r.filename)).toEqual(["running.tif", "replaced.tif"]);
  expect(db.rows("tiff_optimization_queue")[1]).toMatchObject({ new_file_size: 10, original_deleted: true });
});

it("a purge is not done when the files left could not be counted", async () => {
  const db = database({ assets: [{ id: ASSET_ID, modified_at: "2000-01-01", is_deleted: false, style_group_id: null }] });
  const update = db.client.from;
  // The count is the read after the soft-delete.
  db.client.from = (table) => {
    if (db.writes.some((write) => write.op === "update")) db.fail("select", "assets");
    return update(table);
  };
  await answersFailure(() => handlePurgeOldAssets({ cutoff_date: "2020-01-01" }));
});

it("a sibling picture is reported as linked only when it was saved", async () => {
  const path = "folder/a.jpg";
  const db = database({
    style_groups: [{ id: "group-1", sku: "S", folder_path: "folder" }],
    agent_requests: [{
      kind: "SIBLING_SCAN",
      payload: { folder_path: "folder" },
      status: "done",
      result: { images: [{ relative_path: path, filename: "a.jpg" }] },
      finished_at: new Date().toISOString(),
    }],
    assets: [{ id: ASSET_ID, relative_path: path }],
  });
  const ingest = async () =>
    (await (await handleIngestSiblingImages({ style_group_id: "group-1", images: [{ relative_path: path }] }, "user-1")).json()).summary;
  db.fail("update", "assets");
  expect(await ingest()).toEqual({ created: 0, linked: 0, errors: 1 });
  db.recover();
  expect(await ingest()).toEqual({ created: 0, linked: 1, errors: 0 });
});

describe("shared lookups", () => {
  it("a failed settings read is not remembered as an empty setting", async () => {
    const db = database({ admin_config: [{ key: "SYNTHETIC", value: ["a"] }] }).fail("select", "admin_config");
    // deno-lint-ignore no-explicit-any
    const read = () => getCachedConfig(db.client as any, "SYNTHETIC");
    await expect(read()).rejects.toThrow("Could not read the metadata settings");
    db.recover();
    expect(await read()).toEqual(["a"]);
  });

  it("older copies do not call a file missing when it could not be read", async () => {
    const db = database({ assets: [{ id: ASSET_ID, relative_path: "folder/a.ai" }] }).fail("select", "assets");
    await expect(requestSnapshotVersions(db.client, { asset_id: ASSET_ID }, "user-1")).rejects.toThrow("Could not read the file");
    await expect(lookupSavedBy(db.client, { asset_id: ASSET_ID }, { token: null, syncEmails: [] })).rejects.toThrow("Could not read the file");
    db.recover();
    db.fail("select", "agent_requests");
    await expect(getSnapshotResult(db.client, "SNAPSHOT_VERSIONS", { request_id: "r" })).rejects.toThrow("Could not read the SNAPSHOT_VERSIONS request");
  });
});
