import { beforeEach, describe, expect, it, vi } from "vitest";
import { FailingDb } from "../failing-db-harness.ts";

// The Settings and Doctor handlers, with a database that can fail (#2054).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb }));
vi.mock("../service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("../http-server.ts", () => ({ serve: vi.fn() }));

import {
  handleCheckRenderJob,
  handleClearJunkRenderJobs,
  handleCreatePairingCode,
  handleDoctor,
  handleGenerateAgentKey,
  handleRemoveAgentRegistration,
  handleRequeueAllNoPreview,
  handleRequeueBrokenThumbnails,
  handleSendTestRender,
} from "./agent-handlers.ts";

const database = (tables: Record<string, Record<string, unknown>[]> = {}) => state.db = new FailingDb(tables);
const BROKEN = "Thumbnail not found in storage (404)";
const file = (n: number, fields: Record<string, unknown> = {}) => ({
  // Real ids are 36 characters, which is what makes a long list pass the address limit.
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  filename: `art-${n}.ai`,
  relative_path: `Decor/art-${n}.ai`,
  file_type: "ai",
  is_deleted: false,
  file_missing_at: null,
  thumbnail_url: null,
  thumbnail_error: "no_pdf_compat",
  ...fields,
});

beforeEach(() => vi.restoreAllMocks());

describe("a failed lookup is not a missing row", () => {
  it("does not say an agent is missing", async () => {
    const db = database({ agent_registrations: [{ id: "agent-1" }] }).fail("select", "agent_registrations");
    await expect(handleRemoveAgentRegistration({ agent_id: "agent-1" })).rejects.toThrow("Could not read the agent registration");
    db.recover();
    expect((await handleRemoveAgentRegistration({ agent_id: "agent-2" })).status).toBe(404);
    expect((await handleRemoveAgentRegistration({ agent_id: "agent-1" })).status).toBe(200);
  });

  it("does not register an agent twice", async () => {
    const db = database({ agent_registrations: [{ id: "agent-1", agent_name: "Synthetic" }] }).fail("select", "agent_registrations");
    await expect(handleGenerateAgentKey({ agent_name: "Synthetic", agent_type: "bridge" }, "user-1")).rejects.toThrow("Could not read");
    expect(db.rows("agent_registrations")).toHaveLength(1);
  });

  it("does not make a second pairing code", async () => {
    const db = database().fail("select", "agent_pairings");
    await expect(handleCreatePairingCode({ agent_type: "bridge" }, "user-1")).rejects.toThrow("Could not read the pairing codes");
    expect(db.writes).toEqual([]);
  });

  it("answers 404 only for a render job that does not exist", async () => {
    const db = database();
    expect((await handleCheckRenderJob({ job_id: "job-1" })).status).toBe(404);
    db.fail("select", "render_queue");
    expect((await handleCheckRenderJob({ job_id: "job-1" })).status).toBe(500);
  });
});

describe("requeueing files", () => {
  it("queues every file, skips active ones and clears old failures, in a large library", async () => {
    const assets = Array.from({ length: 450 }, (_, n) => file(n));
    const db = database({
      assets,
      render_queue: [
        { id: "active", asset_id: assets[0].id, status: "claimed" },
        { id: "old", asset_id: assets[400].id, status: "failed" },
      ],
    });
    expect(await (await handleRequeueAllNoPreview()).json()).toEqual({ ok: true, queued: 449, skipped: 1 });
    expect(db.rows("render_queue").filter((job) => job.status === "pending")).toHaveLength(449);
    expect(db.rows("render_queue").some((job) => job.id === "old")).toBe(false);
  });

  it("does not queue a file twice when the active jobs cannot be read", async () => {
    const db = database({ assets: [file(1)] }).fail("select", "render_queue");
    await expect(handleRequeueAllNoPreview()).rejects.toThrow("Could not read the queued render jobs");
    expect(db.writes).toEqual([]);
  });

  it("finds the broken thumbnails again after a failure half way", async () => {
    const asset = file(1, { thumbnail_url: "https://example.test/gone.jpg", thumbnail_error: BROKEN });
    const db = database({ assets: [asset], render_queue: [{ id: "old", asset_id: asset.id, status: "failed" }] })
      .fail("upsert", "render_queue");
    await expect(handleRequeueBrokenThumbnails()).rejects.toThrow("Could not save the render queue");
    // Clearing only the URL would trigger an automatic render in the database.
    expect(db.rows("assets")[0]).toEqual(asset);
    expect(db.rows("render_queue")).toHaveLength(0);
    db.recover();
    expect(await (await handleRequeueBrokenThumbnails()).json()).toEqual({ ok: true, queued: 1, skipped: 0 });
    expect(db.rows("assets")[0]).toMatchObject({ thumbnail_url: null, thumbnail_error: null });
  });

  it("clears the broken mark of a file that is already queued", async () => {
    const asset = file(1, { thumbnail_error: BROKEN });
    const db = database({ assets: [asset], render_queue: [{ id: "active", asset_id: asset.id, status: "pending" }] });
    expect(await (await handleRequeueBrokenThumbnails()).json()).toEqual({ ok: true, queued: 0, skipped: 1 });
    expect(db.rows("assets")[0].thumbnail_error).toBeNull();
  });

  const rendered = (n: number, fields: Record<string, unknown> = {}) =>
    file(n, {
      thumbnail_url: `https://example.test/thumb-${n}.jpg`,
      hires_url: `https://example.test/hires-${n}.jpg`,
      thumbnail_error: null,
      file_size: 2 * 1024 * 1024,
      ...fields,
    });

  it("does not send a test render when the old job could not be removed", async () => {
    const db = database({ assets: [rendered(1)] }).fail("delete", "render_queue");
    await expect(handleSendTestRender()).rejects.toThrow("Could not save the render queue");
    expect(db.writes).toEqual([]);
  });

  it("picks an eligible healthy rendered asset and skips excluded, junk, missing, unsupported, and broken files", async () => {
    const eligible = rendered(9, { relative_path: "Decor/Projects/eligible.ai", filename: "eligible.ai" });
    const db = database({
      assets: [
        rendered(1, { relative_path: "Decor/_old/old.ai", filename: "old.ai" }),
        rendered(2, { relative_path: "Decor/@eaDir/meta.ai", filename: "meta.ai" }),
        rendered(3, { relative_path: "Decor/TEMP/tmp.ai", filename: "tmp.ai" }),
        rendered(4, { relative_path: "Decor\\TEMP\\win-tmp.ai", filename: "win-tmp.ai" }),
        rendered(5, { relative_path: "Decor/._junk.ai", filename: "._junk.ai" }),
        rendered(6, { relative_path: "Decor/missing.ai", filename: "missing.ai", file_missing_at: "2026-12-20T00:00:00Z" }),
        rendered(7, { relative_path: "Decor/photo.jpg", filename: "photo.jpg", file_type: "jpg" }),
        file(8, { relative_path: "Decor/Projects/broken.ai", filename: "broken.ai" }),
        rendered(10, { relative_path: "Decor/Projects/no-hires.ai", filename: "no-hires.ai", hires_url: null }),
        eligible,
      ],
    });
    const body = await (await handleSendTestRender()).json();
    expect(body).toMatchObject({ ok: true, asset_id: eligible.id });
    expect(db.rows("render_queue")).toMatchObject([{ asset_id: eligible.id, status: "pending" }]);
  });

  it("paginates past more than 200 excluded rendered files", async () => {
    const excluded = Array.from({ length: 205 }, (_, n) => rendered(n, { relative_path: `Decor/_old/art-${n}.ai` }));
    const eligible = rendered(999, { relative_path: "Decor/Projects/valid.pdf", filename: "valid.pdf", file_type: "pdf" });
    const db = database({ assets: [...excluded, eligible] });
    const body = await (await handleSendTestRender()).json();
    expect(body).toMatchObject({ ok: true, asset_id: eligible.id });
    expect(db.rows("render_queue")).toMatchObject([{ asset_id: eligible.id, status: "pending" }]);
  });

  it("prefers a rendered asset under 25 MB and uses an oversize one only when no smaller file exists", async () => {
    const oversize = rendered(2, {
      relative_path: "Decor/Projects/huge.psd",
      filename: "huge.psd",
      file_type: "psd",
      file_size: 40 * 1024 * 1024,
    });
    const rightSized = rendered(3, {
      relative_path: "Decor/Projects/small.ai",
      filename: "small.ai",
      file_type: "ai",
      file_size: 2 * 1024 * 1024,
    });
    database({ assets: [oversize, rightSized] });
    expect(await (await handleSendTestRender()).json()).toMatchObject({ ok: true, asset_id: rightSized.id });

    database({ assets: [oversize] });
    expect(await (await handleSendTestRender()).json()).toMatchObject({ ok: true, asset_id: oversize.id });
  });

  it("returns 400 and writes no job when no eligible rendered asset exists", async () => {
    const db = database({
      assets: [
        file(1, { relative_path: "Decor/Projects/broken.ai" }),
        rendered(2, { relative_path: "Decor/_old/old.ai" }),
        rendered(3, { relative_path: "Decor/missing.ai", file_missing_at: "2026-12-20T00:00:00Z" }),
      ],
    });
    const res = await handleSendTestRender();
    expect(res.status).toBe(400);
    expect(db.writes).toEqual([]);
  });

  it("clears junk jobs from a long queue", async () => {
    const assets = Array.from({ length: 300 }, (_, n) => file(n, { filename: n === 299 ? ".DS_Store" : "art.ai", relative_path: "folder/art.ai" }));
    const db = database({ assets, render_queue: assets.map((a, n) => ({ id: `job-${n}`, asset_id: a.id, status: "pending" })) });
    expect(await (await handleClearJunkRenderJobs()).json()).toEqual({ ok: true, cleared: 1 });
    expect(db.rows("render_queue")[299].status).toBe("failed");
  });
});

describe("doctor", () => {
  const healthy = () => ({ agent_registrations: [{ id: "agent-1", agent_name: "Synthetic", agent_type: "bridge", last_heartbeat: new Date().toISOString() }] });
  const issues = async () => (await (await handleDoctor()).json()).issues as Array<{ code: string; details: string }>;

  it("names what it could not read instead of reporting all clear", async () => {
    database(healthy()).fail("select", "render_queue");
    const found = await issues();
    expect(found.map((issue) => issue.code)).toEqual(["DATABASE_READ_FAILED"]);
    expect(found[0].details).toContain("pending renders, stale render jobs, failed render jobs");
    expect(found[0].details).not.toContain("secret-row");
  });

  it("still reports all clear when every check was read", async () => {
    database(healthy());
    expect((await issues()).map((issue) => issue.code)).toEqual(["ALL_CLEAR"]);
  });
});
