import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";
import { RETIRED_MISSING_MARKER, RETIRED_STALE_MARKER } from "./stale-asset-retirement.ts";

// Hidden records must not be re-read on every scan unless changed or revivable (#2405).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const KEY = "synthetic-agent-key";
const PATH = "x/hidden-a.ai";
const PICTURE = "https://example.test/thumbnails/hidden-a.jpg";
const CREATED = "2026-10-01T10:00:00.000Z";
const SAVED = "2026-10-01T10:00:00.000Z";
const RETIRED_AT = "2026-11-01T10:00:00.000Z";
const EDITED = "2026-12-20T10:00:00.000Z";

const asset = (overrides: Record<string, unknown> = {}) => ({
  id: "asset-1",
  relative_path: PATH,
  filename: "hidden-a.ai",
  file_type: "ai",
  file_size: 100,
  is_deleted: true,
  created_at: CREATED,
  modified_at: SAVED,
  last_seen_at: CREATED,
  quick_hash: "qh-1",
  quick_hash_version: 1,
  content_sha256: null,
  thumbnail_url: PICTURE,
  thumbnail_error: null,
  hires_url: null,
  width: 0,
  height: 0,
  style_group_id: null,
  ...overrides,
});

function database(row: Record<string, unknown> = asset(), tables: Record<string, Record<string, unknown>[]> = {}) {
  return state.db = new FailingDb({
    agent_registrations: [{
      id: "agent-1",
      agent_name: "Synthetic",
      agent_type: "bridge",
      agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
      metadata: {},
    }],
    assets: [row],
    ...tables,
  });
}

async function callRaw(action: string, body: Record<string, unknown> = {}) {
  const response = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

async function call(action: string, body: Record<string, unknown> = {}) {
  const { status, body: answer } = await callRaw(action, body);
  expect(status, JSON.stringify(answer)).toBe(200);
  return answer;
}

const stored = () => state.db.rows("assets")[0];

const checkChanged = (overrides: Record<string, unknown> = {}) =>
  call("check-changed", {
    files: [{
      relative_path: PATH,
      modified_at: SAVED,
      file_size: 100,
      ...overrides,
    }],
  });

const ingest = (overrides: Record<string, unknown> = {}) =>
  call("ingest", {
    relative_path: PATH,
    filename: "hidden-a.ai",
    file_type: "ai",
    file_size: 100,
    modified_at: SAVED,
    quick_hash: "qh-1",
    quick_hash_version: 1,
    ...overrides,
  });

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

describe("check-changed with hidden records (#2405)", () => {
  it("skips an unchanged hidden record with no history and a retryable thumbnail error", async () => {
    const db = database(asset({ thumbnail_url: null, thumbnail_error: "deferred_to_windows_agent" }));
    const res = await checkChanged();
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [],
      existing_content_identities: [],
      existing_thumbnails: [],
      old_sheets: [],
    });
    expect(stored().is_deleted).toBe(true);
    expect(db.writes).toEqual([]);
  });

  it("skips an unchanged hidden record with no history that would otherwise qualify for hi-res backfill", async () => {
    const db = database(asset({ thumbnail_url: PICTURE, hires_url: null, width: 0, height: 0 }));
    const res = await checkChanged();
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [],
      existing_content_identities: [],
      existing_thumbnails: [],
      old_sheets: [],
    });
    expect(stored().is_deleted).toBe(true);
    expect(db.writes).toEqual([]);
  });

  it("treats 1 ms mtime drift on a hidden record as unchanged", async () => {
    database(asset());
    const drifted = new Date(Date.parse(SAVED) + 1).toISOString();
    const res = await checkChanged({ modified_at: drifted });
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [],
      existing_content_identities: [],
      existing_thumbnails: [],
      old_sheets: [],
    });
  });

  it("skips an unchanged hidden record whose latest history is a normal move path", async () => {
    database(asset(), {
      asset_path_history: [{
        id: "hist-1",
        asset_id: "asset-1",
        old_relative_path: PATH,
        new_relative_path: "Decor/Moved/other.ai",
        detected_at: RETIRED_AT,
      }],
    });
    const res = await checkChanged();
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [],
      existing_content_identities: [],
      existing_thumbnails: [],
    });
  });

  it("uses the newest history entry by timestamp when an older retirement was superseded by a move", async () => {
    database(asset(), {
      asset_path_history: [
        {
          id: "hist-1",
          asset_id: "asset-1",
          old_relative_path: PATH,
          new_relative_path: RETIRED_MISSING_MARKER,
          detected_at: "2026-10-15T10:00:00.000Z",
        },
        {
          id: "hist-2",
          asset_id: "asset-1",
          old_relative_path: PATH,
          new_relative_path: "Decor/Moved/other.ai",
          detected_at: RETIRED_AT,
        },
      ],
    });
    const res = await checkChanged();
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [],
      existing_content_identities: [],
      existing_thumbnails: [],
    });
  });

  it("skips an unchanged hidden record whose retirement was already consumed by an earlier revival", async () => {
    database(asset({ last_seen_at: "2026-11-02T10:00:00.000Z" }), {
      asset_path_history: [{
        id: "hist-1",
        asset_id: "asset-1",
        old_relative_path: PATH,
        new_relative_path: RETIRED_MISSING_MARKER,
        detected_at: RETIRED_AT,
      }],
    });
    const res = await checkChanged();
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [],
    });
  });

  it.each([
    ["size changed", { file_size: 200 }, "qh-2"],
    ["modified date moved more than 1 ms", { modified_at: EDITED }, "qh-2"],
  ])("sends a hidden record when %s and keeps it hidden on ingest", async (_label, diff, nextHash) => {
    database(asset());
    const first = await checkChanged(diff);
    expect(first.changed).toEqual([PATH]);
    expect(first.existing_thumbnails).toEqual([{ relative_path: PATH, quick_hash: "qh-1", thumbnail_url: PICTURE }]);

    const updated = await ingest({ ...diff, quick_hash: nextHash });
    expect(updated.action).toBe("updated");
    expect(stored().is_deleted).toBe(true);
    expect(stored().quick_hash).toBe(nextHash);
    if ("file_size" in diff) expect(stored().file_size).toBe(diff.file_size);
    if ("modified_at" in diff) expect(stored().modified_at).toBe(diff.modified_at);

    const second = await checkChanged(diff);
    expect(second.changed).toEqual([]);
    expect(second.needs_thumbnail).toEqual([]);
  });

  it.each([
    ["missing-from-nas retirement", RETIRED_MISSING_MARKER],
    ["stale-duplicate retirement", `${RETIRED_STALE_MARKER}survivor-1`],
  ])("sends and revives an unchanged hidden record with a %s", async (_label, marker) => {
    database(asset({ last_seen_at: CREATED }), {
      asset_path_history: [{
        id: "hist-1",
        asset_id: "asset-1",
        old_relative_path: PATH,
        new_relative_path: marker,
        detected_at: RETIRED_AT,
      }],
    });

    const res = await checkChanged();
    expect(res.changed).toEqual([PATH]);
    expect(res.existing_thumbnails).toEqual([{ relative_path: PATH, quick_hash: "qh-1", thumbnail_url: PICTURE }]);

    const revived = await ingest();
    expect(revived.action).toBe("updated");
    expect(stored().is_deleted).toBe(false);
    expect(Date.parse(stored().last_seen_at as string)).toBeGreaterThan(Date.parse(RETIRED_AT));
  });

  it("answers 500 when asset_path_history cannot be read for an unchanged hidden record", async () => {
    database(asset()).fail("select", "asset_path_history");
    const { status } = await callRaw("check-changed", {
      files: [{ relative_path: PATH, modified_at: SAVED, file_size: 100 }],
    });
    expect(status).toBe(500);
  });

  it("leaves unchanged live records unaffected and skips asset_path_history when none are hidden", async () => {
    database(asset({ is_deleted: false, thumbnail_url: PICTURE, hires_url: null, width: 0, height: 0 })).fail("select", "asset_path_history");
    const res = await checkChanged();
    expect(res).toMatchObject({
      ok: true,
      changed: [],
      needs_thumbnail: [PATH],
      existing_content_identities: [{ relative_path: PATH, filename: "hidden-a.ai", quick_hash: "qh-1" }],
      existing_thumbnails: [{ relative_path: PATH, quick_hash: "qh-1", thumbnail_url: PICTURE }],
    });
  });
});
