import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";

// The change check and the render queue must agree on which files need a render (#2197).
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const KEY = "synthetic-agent-key";
const PATH = "x/a.ai";
const PICTURE = "https://example.test/thumbnails/asset-1.jpg";
const HIRES = "https://example.test/hires/asset-1.jpg";
const CREATED = "2026-11-01T10:00:00.000Z";
const SAVED = "2026-10-01T10:00:00.000Z";
const EDITED = "2026-12-20T10:00:00.000Z";
const RENDERED = { thumbnail_url: PICTURE, hires_url: HIRES, width: 800, height: 600 };

const file = (overrides: Record<string, unknown> = {}) => ({
  id: "asset-1",
  relative_path: PATH,
  filename: "a.ai",
  file_type: "ai",
  file_size: 10,
  is_deleted: false,
  created_at: CREATED,
  modified_at: SAVED,
  last_seen_at: CREATED,
  quick_hash: "h1",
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

async function call(action: string, body: Record<string, unknown> = {}) {
  const response = await state.handler(
    new Request("http://localhost/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  const answer = await response.json();
  expect(response.status, JSON.stringify(answer)).toBe(200);
  return answer;
}

function database(asset: Record<string, unknown> = file(), tables: Record<string, Record<string, unknown>[]> = {}) {
  return state.db = new FailingDb({
    agent_registrations: [{
      id: "agent-1",
      agent_name: "Synthetic",
      agent_type: "bridge",
      agent_key_hash: createHash("sha256").update(KEY).digest("hex"),
      metadata: {},
    }],
    assets: [asset],
    ...tables,
  });
}

const stored = () => state.db.rows("assets")[0];
const openJobs = () => state.db.rows("render_queue").filter((job) => job.status === "pending");
const queue = () => call("queue-render", { asset_id: "asset-1" });
const ingest = (overrides: Record<string, unknown> = {}) =>
  call("ingest", {
    relative_path: PATH,
    filename: "a.ai",
    file_type: "ai",
    file_size: 10,
    modified_at: EDITED,
    quick_hash: "h2",
    quick_hash_version: 1,
    thumbnail_error: "deferred_to_windows_agent",
    ...overrides,
  });
const check = () => call("check-changed", { files: [{ relative_path: PATH, modified_at: stored().modified_at, file_size: 10 }] });

/** Claims the waiting job the way claim_render_jobs does. */
function claim(at = new Date().toISOString()) {
  const job = openJobs()[0];
  Object.assign(job, { status: "claimed", claimed_at: at, attempts: 1 });
  return job.id as string;
}
const complete = (jobId: string, body: Record<string, unknown> = { success: true, ...RENDERED }) => call("complete-render", { job_id: jobId, ...body });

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

describe("which files are rendered", () => {
  it("(a) queues a file whose large picture is missing and whose size is unknown", async () => {
    database();
    expect((await check()).needs_thumbnail).toEqual([PATH]);
    await queue();
    expect(openJobs()).toHaveLength(1);
  });

  it("picks up to 10 edited files and up to 3 others, neither using up the other", async () => {
    const pick = async (edited: number, others: number) => {
      const rows = [
        ...Array.from({ length: others }, (_, i) => ({ relative_path: `x/other-${i}.ai`, modified_at: SAVED })),
        ...Array.from({ length: edited }, (_, i) => ({ relative_path: `x/edited-${i}.ai`, modified_at: EDITED })),
      ];
      database().rows("assets").push(...rows.map((row) => file({ id: row.relative_path, ...row })));
      const picked: string[] = (await call("check-changed", { files: rows.map((row) => ({ ...row, file_size: 10 })) })).needs_thumbnail;
      const editedPicked = picked.filter((path) => path.includes("edited")).length;
      return [editedPicked, picked.length - editedPicked];
    };
    expect(await pick(12, 5)).toEqual([10, 3]);
    expect(await pick(0, 5)).toEqual([0, 3]);
    expect(await pick(12, 0)).toEqual([10, 0]);
  });

  it("every file picked as edited is accepted by the render queue and gets a new address", async () => {
    // Saved again since it was added; replaced by an older version; refreshed before and now out of date.
    for (const overrides of [{ modified_at: EDITED }, { width: null, height: null }, { thumbnail_url: `${PICTURE}?v=1` }]) {
      database(file(overrides));
      expect((await check()).needs_thumbnail).toEqual([PATH]);
      await queue();
      await complete(claim());
      expect(stored().thumbnail_url).toBe(`${PICTURE}?v=${Date.parse(stored().modified_at as string)}`);
      expect((await check()).needs_thumbnail).toEqual([]);
    }
  });

  it("tells the bridge a picked file has a full hash only when its record has one", async () => {
    const flag = async (overrides: Record<string, unknown>) => {
      database(file(overrides));
      return (await check()).existing_thumbnails.map((entry: { has_content_hash?: boolean }) => entry.has_content_hash);
    };
    expect(await flag({ content_sha256: "sha-1" })).toEqual([true]);
    expect(await flag({ content_sha256: null })).toEqual([undefined]);
    // A changed file is never flagged, so its full hash is made again.
    database(file({ content_sha256: "sha-1" }));
    const changed = await call("check-changed", { files: [{ relative_path: PATH, modified_at: "2026-12-20T00:00:00.000Z", file_size: 11 }] });
    expect(changed.changed).toEqual([PATH]);
    expect(changed.existing_thumbnails[0].has_content_hash).toBeUndefined();
  });

  it("(b) refuses a file that has both pictures", async () => {
    database(file(RENDERED));
    expect((await queue()).reason).toBe("already_has_thumbnail");
    expect(openJobs()).toEqual([]);
  });

  it("(c) refuses a file whose source is known to be small", async () => {
    database(file({ width: 640, height: 480 }));
    expect((await queue()).reason).toBe("already_has_thumbnail");
    expect(openJobs()).toEqual([]);
  });

  it("(d) does not select a file again once its render completed", async () => {
    database(file(), { render_queue: [{ id: "job-1", asset_id: "asset-1", status: "pending" }] });
    await complete(claim());
    expect((await check()).needs_thumbnail).toEqual([]);
  });

  it("(e) queues a file whose content changed, even when it had a large picture", async () => {
    database(file(RENDERED));
    await ingest();
    expect(stored().thumbnail_url).toBe(PICTURE);
    await queue();
    expect(openJobs()).toHaveLength(1);
  });

  it("(f) refuses a file whose date moved but whose content did not", async () => {
    database(file(RENDERED));
    await ingest({ quick_hash: "h1" });
    expect((await queue()).reason).toBe("already_has_thumbnail");
    expect(openJobs()).toEqual([]);
  });
});

describe("marking a picture out of date", () => {
  it("uses the full hash when the quick hash matches", async () => {
    database(file({ ...RENDERED, content_sha256: "s1" }));
    await ingest({ quick_hash: "h1", content_sha256: "s2" });
    expect(stored()).toMatchObject({ hires_url: null, width: null, height: null, thumbnail_url: PICTURE });
  });

  it.each([
    ["a newer hash version", { quick_hash_version: 2 }, {}],
    ["no stored hash", {}, { quick_hash: null }],
    ["no full hash from the bridge", { quick_hash: "h1" }, { content_sha256: "s1" }],
  ])("does nothing on %s", async (_name, incoming, before) => {
    database(file({ ...RENDERED, ...before }));
    await ingest(incoming);
    expect(stored()).toMatchObject(RENDERED);
  });

  it("keeps a picture the bridge made from the new content", async () => {
    database(file(RENDERED));
    await ingest({ thumbnail_url: "https://example.test/thumbnails/new.jpg", hires_url: HIRES, thumbnail_error: undefined, width: 700, height: 900 });
    expect(stored()).toMatchObject({ thumbnail_url: "https://example.test/thumbnails/new.jpg", hires_url: HIRES, width: 700, height: 900 });
  });

  it("gives edited content fresh render tries", async () => {
    database(file({ thumbnail_error: "no_preview_or_render_failed" }));
    await ingest();
    await queue();
    expect(openJobs()).toHaveLength(1);
  });

  it("marks an edit saved through a check-in, whose hash the next scan already knows", async () => {
    database(file(RENDERED), { asset_checkouts: [{ id: "co-1", asset_id: "asset-1", status: "verifying" }] });
    await call("report-checkin-verification", { checkout_id: "co-1", outcome: "verified", final_hash: "h2", final_size: 10 });
    await ingest();
    await queue();
    expect(openJobs()).toHaveLength(1);
  });
});

describe("saving a finished render", () => {
  const waiting = () => ({ render_queue: [{ id: "job-1", asset_id: "asset-1", status: "pending" }] });

  it("keeps the plain address of a file that was never edited", async () => {
    database(file(), waiting());
    await complete(claim());
    expect(stored()).toMatchObject(RENDERED);
  });

  it("gives an edited file a new address, and the same content the same address twice", async () => {
    const edited = file({ modified_at: EDITED });
    database(edited, waiting());
    await complete(claim());
    const first = { ...stored() };
    const version = `?v=${Date.parse(EDITED)}`;
    expect(first).toMatchObject({ thumbnail_url: PICTURE + version, hires_url: HIRES + version });
    database(edited, waiting());
    await complete(claim());
    expect(stored().thumbnail_url).toBe(first.thumbnail_url);
  });

  it("gives a file replaced by an older version a new address, and keeps it in later renders", async () => {
    database(file(RENDERED));
    const older = "2026-09-01T10:00:00.000Z";
    await ingest({ modified_at: older });
    await queue();
    await complete(claim());
    const address = `${PICTURE}?v=${Date.parse(older)}`;
    expect(stored().thumbnail_url).toBe(address);
    state.db.rows("render_queue").push({ id: "job-2", asset_id: "asset-1", status: "pending" });
    await complete(claim());
    expect(stored().thumbnail_url).toBe(address);
  });

  it("renders again when the file was edited while a render was running", async () => {
    database(file(RENDERED), waiting());
    const running = claim(new Date(Date.now() - 60_000).toISOString());
    await ingest();
    expect((await queue()).already_queued).toBe(true);
    await complete(running);
    // The old content must not be stored under the new address, where browsers would keep it.
    expect(stored()).toMatchObject({ thumbnail_url: PICTURE, hires_url: null, width: null });
    expect(openJobs()).toHaveLength(1);
    await complete(claim());
    expect(stored().hires_url).toBe(`${HIRES}?v=${Date.parse(EDITED)}`);
    expect(openJobs()).toEqual([]);
    expect((await check()).needs_thumbnail).toEqual([]);
  });

  it("keeps the picture when the render fails, and stops selecting the file", async () => {
    database(file(), { render_queue: [1, 2, 3].map((n) => ({ id: `job-${n}`, asset_id: "asset-1", status: n === 3 ? "pending" : "failed" })) });
    await complete(claim(), { success: false, error: "render timed out" });
    expect(stored().thumbnail_url).toBe(PICTURE);
    expect((await check()).needs_thumbnail).toEqual([]);
  });

  it("stops selecting a file whose render kills the agent every time", async () => {
    database(file(), { render_queue: [{ id: "job-1", asset_id: "asset-1", status: "claimed", attempts: 5, lease_expires_at: "2026-12-20T09:00:00.000Z" }] });
    await call("claim-render");
    expect(stored().thumbnail_url).toBe(PICTURE);
    expect((await check()).needs_thumbnail).toEqual([]);
  });
});
