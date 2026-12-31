import { beforeEach, describe, expect, it, vi } from "vitest";
import { FailingDb } from "../failing-db-harness.ts";

const state = vi.hoisted(() => ({ db: undefined as unknown as FailingDb }));
vi.mock("../service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("../style-group-counts-refresh.ts", () => ({ refreshStyleGroupCounts: () => Promise.resolve({ ok: true }) }));

import {
  handleGetSiblingScanByFolder,
  handleGetSiblingScanResult,
  handleIngestSiblingImages,
  handleListSiblingImages,
  queueSiblingScan,
} from "./sibling-scan-handlers.ts";

type Row = Record<string, unknown>;
const USER = "user-901";
const GROUPS = [["g1", "arts/group"], ["g2", "arts/other"], ["g3", "arts/third"], ["g4", "arts/fourth"]];
const scans = () => state.db.rows("agent_requests");
const assets = () => state.db.rows("assets");

function addScan(folder_path: string, images: Row[], more: Row = {}) {
  const now = new Date().toISOString();
  scans().push({
    id: `scan-${scans().length + 1}`,
    kind: "SIBLING_SCAN",
    payload: { folder_path },
    status: "done",
    result: { images },
    error: null,
    created_at: now,
    finished_at: now,
    ...more,
  });
}
async function result(answer: Response | Promise<Response>) {
  const response = await answer;
  return { status: response.status, body: await response.json() };
}
const refused = (status: number, text: string) => ({ status, body: { ok: false, error: expect.stringContaining(text) } });
const list = (style_group_id: string, folder_path: string) => result(handleListSiblingImages({ folder_path, style_group_id }, USER));
const ingest = (images: unknown) => result(handleIngestSiblingImages({ style_group_id: "g1", images }, USER));

beforeEach(() => {
  for (const method of ["log", "warn"] as const) vi.spyOn(console, method).mockImplementation(() => {});
  state.db = new FailingDb({ style_groups: GROUPS.map(([id, folder_path]) => ({ id, sku: `SKU-${id}`, folder_path })) });
});

describe("list-sibling-images", () => {
  it("refuses a folder that is not the group's, a missing group and a parent segment", async () => {
    expect(await list("g1", "arts/other")).toEqual(refused(400, "not this style group's folder"));
    expect(await list("missing", "arts/group")).toEqual(refused(404, "Style group not found"));
    expect(await list("g1", "../arts/group")).toEqual(refused(400, "under the NAS root"));
    expect(scans()).toEqual([]);
  });

  it("asks for the folder in its normal form", async () => {
    expect((await list("g1", "\\arts\\group\\")).status).toBe(200);
    expect(scans()).toMatchObject([{ status: "waiting", payload: { folder_path: "arts/group", requested_by: USER } }]);
  });

  it("allows a person three open scans, also when they are asked for at once", async () => {
    const answers = await Promise.all(GROUPS.map(([id, folder]) => list(id, folder)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 200, 200, 429]);
    expect(scans().filter((scan) => scan.status === "waiting")).toHaveLength(3);
  });

  it("lets the clean-up scan a folder without a group", async () => {
    // deno-lint-ignore no-explicit-any
    expect((await result(queueSiblingScan(state.db.client as any, "arts/ungrouped", null))).status).toBe(200);
    expect(scans()).toMatchObject([{ payload: { folder_path: "arts/ungrouped", style_group_id: null } }]);
  });

  it("the clean-up replaces a recent failure, while a person still sees it", async () => {
    addScan("arts/group", [], { status: "failed", result: null, error: "No access" });
    expect((await list("g1", "arts/group")).body).toMatchObject({ status: "failed", error_message: "No access" });
    // deno-lint-ignore no-explicit-any
    expect((await result(queueSiblingScan(state.db.client as any, "arts/group", "g1"))).body.status).toBe("pending");
    expect(scans()).toHaveLength(2);
  });

  it("reuses an open scan and a recent result of the same folder, but not an old one", async () => {
    addScan("arts/group", [], { status: "waiting", result: null, finished_at: null });
    expect((await list("g1", "arts/group")).body).toMatchObject({ status: "pending", request_id: "scan-1" });
    addScan("arts/other", [{ filename: "a.jpg" }]);
    expect((await list("g2", "arts/other")).body).toMatchObject({ status: "completed", images: [{ filename: "a.jpg" }] });
    addScan("arts/third", [], { finished_at: new Date(Date.now() - 11 * 60_000).toISOString() });
    expect((await list("g3", "arts/third")).body.status).toBe("pending");
  });
});

it("the screen reads a scan by its id and by its folder, and no result older than a day", async () => {
  addScan("arts/group", [{ filename: "a.jpg" }]);
  expect((await result(handleGetSiblingScanResult({ request_id: "scan-1" }))).body).toMatchObject({ status: "completed", images: [{ filename: "a.jpg" }] });
  expect((await result(handleGetSiblingScanResult({ request_id: "scan-9" }))).status).toBe(404);
  const byFolder = async () => (await result(handleGetSiblingScanByFolder({ folder_path: "/arts/group/" }))).body;
  expect(await byFolder()).toMatchObject({ found: true, status: "completed", request_id: "scan-1" });
  scans()[0].finished_at = new Date(Date.now() - 25 * 3_600_000).toISOString();
  expect(await byFolder()).toEqual({ ok: true, found: false });
});

describe("ingest-sibling-images", () => {
  const scanned = {
    relative_path: "arts/group/one.jpg",
    filename: "one.jpg",
    file_size: 123,
    thumbnail_url: "https://popdam.nyc3.digitaloceanspaces.com/siblings/0a1b2c3d4e5f6071.jpg",
  };

  it("refuses a path the scan did not find, and never relinks its asset", async () => {
    addScan("arts/group", [scanned]);
    assets().push({ id: "asset-existing", relative_path: "arts/group/missing.jpg", style_group_id: "g2" });
    const { body } = await ingest([{ relative_path: "arts/group/missing.jpg" }]);
    expect(body.summary).toEqual({ created: 0, linked: 0, errors: 1 });
    expect(body.results[0].error).toContain("Not found in this group's folder scan");
    expect(assets()).toMatchObject([{ style_group_id: "g2" }]);
  });

  it("uses the scan's file facts, not the browser's", async () => {
    addScan("arts/group", [scanned]);
    const { body } = await ingest([{
      relative_path: scanned.relative_path,
      filename: "forged.exe",
      file_size: 999999,
      thumbnail_url: "https://evil.invalid/file",
    }]);
    expect(body.summary).toEqual({ created: 1, linked: 0, errors: 0 });
    expect(assets()).toMatchObject([{ ...scanned, style_group_id: "g1" }]);
  });

  it("needs a completed scan of this folder", async () => {
    addScan("arts/other", [scanned]);
    addScan("arts/group", [], { status: "waiting", result: null, finished_at: null });
    expect(await ingest([{ relative_path: scanned.relative_path }])).toEqual(refused(400, "Scan this folder first"));
  });

  it("takes 1 to 50 pictures", async () => {
    for (const images of [[], "not-an-array", Array.from({ length: 51 }, (_, i) => ({ relative_path: `x/${i}.jpg` }))]) {
      expect((await ingest(images)).status).toBe(400);
    }
    expect(assets()).toEqual([]);
  });

  it("links a scanned file that is already known", async () => {
    addScan("arts/group", [scanned]);
    assets().push({ id: "asset-existing", relative_path: scanned.relative_path, style_group_id: "g2" });
    const { body } = await ingest([{ relative_path: scanned.relative_path }]);
    expect(body).toMatchObject({
      summary: { created: 0, linked: 1, errors: 0 },
      results: [{ filename: "one.jpg", action: "linked", asset_id: "asset-existing" }],
    });
    expect(assets()).toMatchObject([{ style_group_id: "g1" }]);
  });
});
