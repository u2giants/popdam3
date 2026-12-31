/** The kinds of request on the list of agent requests (#2107), through the real admin-api and agent-api. */
import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { FailingDb } from "./failing-db-harness.ts";

type Json = Record<string, unknown>;
type Handler = (req: Request) => Promise<Response>;

const state = vi.hoisted(() => ({
  handler: (() => Promise.reject(new Error("not loaded"))) as unknown as Handler,
  db: undefined as unknown as FailingDb,
}));
vi.mock("./http-server.ts", () => ({ serve: (handler: Handler) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));
vi.mock("./admin-auth.ts", () => ({
  authenticateUser: () => Promise.resolve({ ok: true, userId: "user-1", via: "jwt" }),
  requireAdmin: () => Promise.resolve({ ok: true, userId: "user-1", via: "jwt" }),
}));
vi.mock("./dam-gate.ts", async (original) => ({ ...await original<object>(), damAccessRefusal: () => Promise.resolve(null) }));

const KEYS = { "agent-1": "synthetic-bridge-1", "agent-2": "synthetic-bridge-2", windows: "synthetic-windows" };
type Agent = keyof typeof KEYS;
const MINUTE = 60_000;
const [A, B] = [randomUUID(), randomUUID()];
const found = (path: string) => ({ ok: true, versions: [{ source_path: path, size: 7 }], truncated: false });

let agentApi: Handler;
let adminApi: Handler;

async function post(handler: Handler, headers: Record<string, string>, body: Json) {
  const response = await handler(
    new Request("https://example.test", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }),
  );
  return { status: response.status, body: await response.json() };
}
const admin = (action: string, body: Json) => post(adminApi, { Authorization: "Bearer synthetic" }, { action, ...body });
const agent = (id: Agent, action: string, body: Json) => post(agentApi, { "x-agent-key": KEYS[id] }, { action, ...body });

const ask = async (asset_id: string) => (await admin("request-snapshot-versions", { asset_id })).body.request_id as string;
const answer = async (request_id: string) => (await admin("get-snapshot-versions-result", { request_id })).body.result;
const report = async (id: Agent, request_id: string, result: Json) => (await agent(id, "report-snapshot-versions", { request_id, ...result })).body;
async function commandsFor(id: Agent) {
  const { status, body } = await agent(id, "heartbeat", { agent_id: id, counters: {} });
  expect(status).toBe(200);
  return body.commands;
}
const searchFor = async (id: Agent) => (await commandsFor(id)).snapshot_versions;
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  await import("../agent-api/index.ts");
  agentApi = state.handler;
  await import("../admin-api/index.ts");
  adminApi = state.handler;
}, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-01-01T12:00:00.000Z") });
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
  const db = state.db = new FailingDb({
    agent_registrations: Object.entries(KEYS).map(([id, key]) => ({
      id,
      agent_name: id,
      agent_type: id === "windows" ? "windows-render" : "bridge",
      agent_key_hash: createHash("sha256").update(key).digest("hex"),
      metadata: {},
    })),
    assets: [A, B].map((id) => ({ id, relative_path: `art/${id}.ai`, filename: `${id}.ai`, is_deleted: false })),
  });
  db.rpcs.agent_registrations_apply_metadata = ({ p_agent_id, p_set }) =>
    Object.assign(db.rows("agent_registrations").find((row) => row.id === p_agent_id)!.metadata as Json, p_set);
  db.rpcs.dam_asset_path_candidates = ({ p_asset_id }) => [`art/${p_asset_id}.ai`, `old/${p_asset_id}.ai`];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("a second search waits instead of being refused, and each person gets their own answer", async () => {
  const first = await ask(A);
  later(1);
  const second = await ask(B);
  expect(await searchFor("agent-1")).toEqual({ request_id: first, candidates: [`art/${A}.ai`, `old/${A}.ai`] });
  expect(await answer(first)).toBeNull();
  expect(await report("agent-1", first, found("old/a.ai"))).toEqual({ ok: true });
  expect(await searchFor("agent-1")).toMatchObject({ request_id: second });
  await report("agent-1", second, found("old/b.ai"));
  expect(await answer(first)).toEqual({ request_id: first, ...found("old/a.ai") });
  expect(await answer(second)).toEqual({ request_id: second, ...found("old/b.ai") });
});

it("the paths come from the server, never from the browser", async () => {
  await admin("request-snapshot-versions", { asset_id: A, candidates: ["../elsewhere"] });
  expect((await searchFor("agent-1")).candidates).toEqual([`art/${A}.ai`, `old/${A}.ai`]);
});

it("offers the search again when the agent stops, and says so after three tries", async () => {
  const id = await ask(A);
  for (let attempt = 1; attempt <= 3; attempt++) {
    expect(await searchFor("agent-1")).toMatchObject({ request_id: id });
    expect(await searchFor("agent-1")).toBeNull();
    later(11);
  }
  expect(await searchFor("agent-1")).toBeNull();
  expect(await answer(id)).toMatchObject({ ok: false, error: expect.stringContaining("stopped before finishing") });
});

it("shows the agent's own error", async () => {
  const id = await ask(A);
  await searchFor("agent-1");
  await report("agent-1", id, { ok: false, error: "no snapshots", versions: [] });
  expect(await answer(id)).toMatchObject({ ok: false, error: "no snapshots" });
});

it("only the agent that holds the search can answer it, once", async () => {
  const id = await ask(A);
  expect(await report("agent-1", id, found("early"))).toEqual({ ok: true, ignored: true });
  await searchFor("agent-1");
  expect(await report("agent-2", id, found("other"))).toEqual({ ok: true, ignored: true });
  expect(await answer(id)).toBeNull();
  await report("agent-1", id, found("right"));
  expect(await report("agent-1", id, found("again"))).toEqual({ ok: true, ignored: true });
  expect(await answer(id)).toMatchObject(found("right"));
});

it("a waiting PDF sample and a search are both handed out, and a failed claim loses neither", async () => {
  state.db.rows("admin_config").push({ key: "WINDOWS_RENDER_POLICY", value: { mode: "fallback_only" } });
  await admin("trigger-pdf-text-sample", { asset_ids: [B] });
  const id = await ask(A);
  state.db.fail("rpc", "claim_agent_requests");
  expect(await searchFor("agent-1")).toBeNull();
  state.db.recover();
  expect(await commandsFor("agent-1")).toMatchObject({ trigger_pdf_text_sample: true, snapshot_versions: { request_id: id } });
});

const listing = (name: string) => ({ entries: [{ name, is_dir: true }] });
const browse = async (path: string) => (await admin("request-dir-browse", { path })).body.request_id as string;
const folder = async (request_id?: string) => (await admin("get-dir-browse-result", { request_id })).body.result;
const reportFolder = async (id: Agent, request_id: string, path: string) =>
  (await agent(id, "report-dir-browse", { request_id, path, ...listing(path) })).body.stored;
const config = (key: string) => state.db.rows("admin_config").find((row) => row.key === key)?.value;

it("two folders asked close together are both listed, each for its own screen", async () => {
  const first = await browse("one");
  later(1);
  const second = await browse("two");
  expect((await commandsFor("agent-1")).browse_dir).toEqual({ request_id: first, path: "one" });
  expect(await folder(first)).toBeNull();
  expect(await reportFolder("agent-1", second, "two")).toBe(false);
  expect(await reportFolder("agent-1", first, "one")).toBe(true);
  expect((await commandsFor("agent-1")).browse_dir).toEqual({ request_id: second, path: "two" });
  await reportFolder("agent-1", second, "two");
  expect(await folder(first)).toMatchObject({ request_id: first, path: "one", listed_at: expect.any(String), ...listing("one") });
  expect(await folder(second)).toMatchObject({ request_id: second, path: "two" });
  // A tab opened before this change names no request.
  expect(await folder()).toMatchObject({ request_id: second });
});

it("wakes the bridge for a new request and for the next one, with no details in the settings row", async () => {
  const waiting = () => ({ status: "pending", requested_at: new Date().toISOString() });
  const first = await browse("one");
  expect(config("DIR_BROWSE_REQUEST")).toEqual(waiting());
  await browse("two");
  await commandsFor("agent-1");
  later(1);
  await reportFolder("agent-1", first, "one");
  expect(config("DIR_BROWSE_REQUEST")).toEqual(waiting());
  await admin("request-path-test", {});
  expect(config("PATH_TEST_REQUEST")).toEqual(waiting());
  for (const key of ["DIR_BROWSE_RESULT", "PATH_TEST_RESULT"]) expect(config(key)).toBeUndefined();
});

it("keeps the request when the bridge cannot be woken", async () => {
  state.db.fail("upsert", "admin_config");
  const id = await browse("one");
  state.db.recover();
  expect((await commandsFor("agent-1")).browse_dir).toEqual({ request_id: id, path: "one" });
});

it("a folder the agent could not read, and one it never answered, both show why", async () => {
  const denied = await browse("one");
  await commandsFor("agent-1");
  await agent("agent-1", "report-dir-browse", { request_id: denied, path: "one", entries: [], error: "outside the scan folders" });
  expect(await folder(denied)).toMatchObject({ error: "outside the scan folders" });
  const lost = await browse("two");
  for (let attempt = 1; attempt <= 3; attempt++) {
    expect((await commandsFor("agent-1")).browse_dir).toEqual({ request_id: lost, path: "two" });
    later(11);
  }
  await commandsFor("agent-1");
  expect(await folder(lost)).toMatchObject({ error: expect.stringContaining("stopped before finishing") });
});

it("a path test uses the saved folders and gives its result to who asked", async () => {
  state.db.rows("admin_config").push({ key: "NAS_CONTAINER_MOUNT_ROOT", value: "/mnt/test" }, { key: "SCAN_ROOTS", value: ["/mnt/test/art"] });
  const { request_id } = (await admin("request-path-test", {})).body;
  const result = async () => (await admin("get-path-test-result", { request_id })).body.result;
  expect((await commandsFor("agent-1")).test_paths).toEqual({ request_id, container_mount_root: "/mnt/test", scan_roots: ["/mnt/test/art"] });
  expect(await result()).toBeNull();
  await agent("agent-1", "report-path-test", { request_id, results: { mount_root_valid: true, scan_root_results: [] } });
  expect(await result()).toEqual({ request_id, mount_root_valid: true, scan_root_results: [], tested_at: new Date().toISOString() });
});

const flag = (id: string) => ({ id, relative_path: `art/${id}.ai`, thumbnail_url: `https://example.test/${id}.jpg` });
const preview = async () => (await admin("get-compat-audit-preview-result", {})).body.preview;

it("a thumbnail preview keeps every flag the agent sends in parts, also when it fails", async () => {
  const id = (await admin("trigger-compat-audit-preview", {})).body.request_id;
  expect((await admin("trigger-compat-audit-preview", {})).body.request_id).toBe(id);
  expect(await preview()).toMatchObject({ status: "pending", request_id: id });
  expect(await commandsFor("agent-1")).not.toHaveProperty("audit_compat_preview");
  expect(await commandsFor("windows")).toMatchObject({ audit_compat_preview: true });
  await agent("windows", "update-compat-audit-preview", { scanned: 200, flagged: [flag("a")] });
  expect(await preview()).toMatchObject({ status: "claimed", scanned: 200, flagged: [flag("a")] });
  await agent("windows", "complete-compat-audit-preview", { scanned: 210, flagged: [flag("a"), flag("b")], error: "stopped" });
  expect(await preview()).toMatchObject({ status: "error", error: "stopped", scanned: 210, flagged: [flag("a"), flag("b")] });
});

it("a full audit stays with the agent as long as it asks for files, and is offered again when it stops", async () => {
  await admin("trigger-compat-audit", {});
  expect(await commandsFor("windows")).toMatchObject({ audit_compat_thumbnails: true });
  for (let i = 0; i < 3; i++) {
    later(9);
    await agent("windows", "get-compat-audit-batch", {});
    expect(await commandsFor("windows")).not.toHaveProperty("audit_compat_thumbnails");
  }
  later(11);
  expect(await commandsFor("windows")).toMatchObject({ audit_compat_thumbnails: true });
  await agent("windows", "complete-compat-audit", { scanned: 5, cleared: 2 });
  expect(state.db.rows("agent_requests")).toMatchObject([{ status: "done", tries: 2, result: { scanned: 5, cleared: 2 } }]);
  expect(await commandsFor("windows")).not.toHaveProperty("audit_compat_thumbnails");
  expect(state.db.rows("admin_config")).toEqual([]);
});

const scanState = async (kind: string) => (await admin("get-scan-request", { kind })).body.request;

it("a stopped scan is told to stop, and one whose agent stopped is offered again from the start", async () => {
  const id = (await admin("trigger-hygiene-scan", {})).body.request_id;
  const take = async () => (await agent("windows", "claim-hygiene-scan", {})).body.request?.request_id;
  const tell = async (more: Json) => (await agent("windows", "report-hygiene-findings", { findings: [], session_id: id, ...more })).body;
  expect((await agent("agent-1", "claim-hygiene-scan", {})).body.request).toBeNull();
  expect(await take()).toBe(id);
  await tell({ progress: { files_checked: 7 } });
  expect(await scanState("HYGIENE_SCAN")).toMatchObject({ status: "claimed", request_id: id, progress: { files_checked: 7 } });
  later(11);
  expect(await scanState("HYGIENE_SCAN")).toMatchObject({ status: "pending", claimed_at: null });
  expect(await take()).toBe(id);
  expect((await admin("cancel-scan-request", { kind: "HYGIENE_SCAN" })).body.cancelled).toBe(true);
  expect(await tell({})).toMatchObject({ cancelled: true });
  await tell({ done: true, error: "Scan cancelled by user" });
  expect(await scanState("HYGIENE_SCAN")).toMatchObject({ status: "cancelled" });
});

it("a TIFF scan that was silent for longer than its time still ends as done", async () => {
  const id = (await admin("trigger-tiff-scan", {})).body.request_id;
  await agent("windows", "claim-tiff-scan", {});
  later(13);
  await agent("windows", "report-tiff-scan", { files: [], session_id: id, done: true });
  expect(await scanState("TIFF_SCAN")).toMatchObject({ status: "completed", request_id: id });
});

it("reads the dates of all asked TIFF files once, in parts, and refuses a second question meanwhile", async () => {
  state.db.tables.tiff_optimization_queue = ["a", "b", "c", "d"].map((id) => ({ id, relative_path: `art/${id}.tif`, status: "completed" }));
  await admin("refresh-tiff-dates", { ids: ["a", "b", "d"] });
  expect((await admin("refresh-tiff-dates", {})).status).toBe(409);
  const next = async () => (await agent("windows", "claim-tiff-reinspect", { batch_size: 2 })).body;
  expect((await next()).jobs.map((job: Json) => job.id)).toEqual(["a", "b"]);
  expect((await next()).jobs.map((job: Json) => job.id)).toEqual(["d"]);
  expect(await next()).toEqual({ ok: true, jobs: [], done: true });
  expect(state.db.rows("agent_requests")).toMatchObject([{ status: "done", result: { processed_count: 3 } }]);
});

it("a sentinel scan goes through all files in batches, and a batch whose agent stopped is offered again", async () => {
  const count = 120;
  state.db.tables.assets = Array.from({ length: count }, (_, i) => {
    const id = `ai-${String(i).padStart(3, "0")}`;
    return { id, filename: `${id}.ai`, relative_path: `art/${id}.ai`, file_type: "ai", is_deleted: false };
  });
  state.db.tables.admin_config = [{ key: "BRIDGE_LATEST_BUILD", value: { version: "1.0.0" } }];
  for (const row of state.db.rows("agent_registrations")) row.metadata = { version_info: { version: "1.0.0" } };
  expect((await admin("trigger-ai-sentinel-scan", {})).status).toBe(200);
  const seen: unknown[] = [];
  const batch = async () => (await commandsFor("agent-1")).ai_sentinel_scan_assets as Json[] | undefined;
  const first = await batch();
  expect(first).toHaveLength(50);
  later(11);
  for (let files = await batch(); files; files = await batch()) {
    seen.push(...files.map((file) => file.id));
    later(1);
    await agent("agent-1", "complete-ai-sentinel-scan", { results: files.map((file) => ({ ...file, asset_id: file.id, is_sentinel: file.id === "ai-007" })) });
  }
  expect(new Set(seen).size).toBe(count);
  expect(seen).toHaveLength(count);
  expect((await admin("get-ai-sentinel-status", {})).body.scan_request).toMatchObject({ status: "completed", found: 1, processed: count, total_ai: count });
});

it("a crawl whose bridge stopped goes on in the same run, and the screens follow it", async () => {
  const shown = () => state.db.config("STYLE_GUIDE_CRAWL_PROGRESS");
  const claim = async () => (await agent("agent-1", "claim-style-guide-crawl", {})).body;
  const { request_id } = (await admin("trigger-style-guide-crawl", {})).body;
  expect((await admin("trigger-style-guide-crawl", {})).body.request_id).toBe(request_id);
  expect((await commandsFor("agent-1")).trigger_style_guide_crawl).toBe(true);
  expect((await commandsFor("agent-1")).trigger_style_guide_crawl).toBe(false);
  const { run_id } = await claim();
  expect(shown()).toEqual({ status: "running", request_id });
  // Reports keep the request with the bridge, however long the crawl takes.
  for (let i = 0; i < 3; i++) {
    later(9);
    await agent("agent-1", "complete-style-guide-crawl", { run_id, files: [], done: false });
  }
  expect((await commandsFor("agent-2")).trigger_style_guide_crawl).toBe(false);
  later(11);
  expect((await commandsFor("agent-1")).trigger_style_guide_crawl).toBe(true);
  expect(await claim()).toMatchObject({ run_id, resumed: true });
  await agent("agent-1", "complete-style-guide-crawl", { run_id, files: [], done: true, total_files: 0, error: "No access" });
  expect(shown()).toMatchObject({ status: "failed", error: "No access" });
  expect((await admin("get-style-guide-crawl-status", {})).body.request).toMatchObject({ status: "error", error: "No access", files_found: 0 });
  // The next crawl is a new run.
  later(1);
  await admin("trigger-style-guide-crawl", {});
  await commandsFor("agent-1");
  expect((await claim()).run_id).not.toBe(run_id);
});

it("the nightly crawl, asked for in the settings, goes through the list once", async () => {
  state.db.rows("admin_config").push({ key: "STYLE_GUIDE_CRAWL_REQUEST", value: { status: "pending" } });
  expect((await commandsFor("agent-1")).trigger_style_guide_crawl).toBe(true);
  expect((await commandsFor("agent-2")).trigger_style_guide_crawl).toBe(false);
  expect(state.db.rows("agent_requests")).toMatchObject([{ kind: "STYLE_GUIDE_CRAWL", status: "taken" }]);
  expect(state.db.config("STYLE_GUIDE_CRAWL_REQUEST")).toEqual({ status: "moved" });
});

it("a scan is queued on the screen, wakes the bridge, and ends with its report or with Stop", async () => {
  state.db.rows("admin_config").push({ key: "SCAN_PROGRESS", value: { status: "idle" } });
  const last = () => state.db.rows("agent_requests").at(-1);
  const { request_id } = (await admin("trigger-scan", {})).body;
  expect(state.db.config("SCAN_PROGRESS")).toEqual({ status: "queued" });
  expect(state.db.config("SCAN_REQUEST")).toMatchObject({ status: "pending" });
  expect((await admin("trigger-scan", {})).body.request_id).toBe(request_id);
  expect(await commandsFor("agent-1")).toMatchObject({ force_scan: true, scan_session_id: request_id });
  await agent("agent-1", "scan-progress", { session_id: request_id, status: "running" });
  // A scan the agent started by itself does not touch the request.
  await agent("agent-1", "scan-progress", { session_id: "own-scan", status: "completed" });
  expect(last()).toMatchObject({ status: "taken" });
  await agent("agent-1", "scan-progress", { session_id: request_id, status: "completed_with_errors", counters: { errors: 1 } });
  expect(last()).toMatchObject({ status: "done", result: { status: "completed_with_errors", counters: { errors: 1 } } });

  await admin("trigger-scan", { agent_id: "agent-2" });
  expect((await commandsFor("agent-1")).force_scan).toBe(false);
  await admin("stop-scan", {});
  expect(last()).toMatchObject({ status: "cancelled" });
  await admin("trigger-scan", {});
  await admin("reset-scan-state", {});
  expect(last()).toMatchObject({ status: "cancelled" });
});

it("a clean-up of blank pictures goes through all files in batches, and a batch whose agent stopped is offered again", async () => {
  const count = 60;
  state.db.tables.assets = Array.from({ length: count }, (_, i) => {
    const id = `ai-${String(i).padStart(3, "0")}`;
    return { id, relative_path: `art/${id}.psd`, file_type: "psd", is_deleted: false, thumbnail_url: "https://example.test/t.jpg" };
  });
  expect((await admin("trigger-blank-thumb-cleanup", {})).body).toMatchObject({ ok: true, total: count });
  const status = async () => (await admin("get-blank-thumb-cleanup-status", {})).body.cleanup;
  expect(await status()).toMatchObject({ status: "pending", processed: 0, total: count });
  const batch = async () => (await commandsFor("agent-1")).blank_thumb_cleanup_assets as Json[] | undefined;
  expect(await batch()).toHaveLength(25);
  expect(await status()).toMatchObject({ status: "claimed" });
  later(11);
  const seen: unknown[] = [];
  for (let files = await batch(); files; files = await batch()) {
    seen.push(...files.map((file) => file.id));
    later(1);
    await agent("agent-1", "complete-blank-thumb-cleanup", { results: files.map((file) => ({ ...file, asset_id: file.id, is_blank: file.id === "ai-007" })) });
  }
  expect(seen).toHaveLength(count);
  expect(new Set(seen).size).toBe(count);
  expect(await status()).toMatchObject({ status: "completed", cleaned: 1, processed: count, total: count });
  expect(state.db.rows("assets").filter((file) => file.thumbnail_url === null).map((file) => file.id)).toEqual(["ai-007"]);
});

const update = async (update_action: string) => (await admin("trigger-agent-update", { update_action, agent_type: "bridge" })).body.request_id;
const updateFor = async (id: Agent) => {
  const { check_update, apply_update } = await commandsFor(id);
  return { check_update, apply_update };
};

it("an update is handed out once, and an install replaces an open check", async () => {
  const check = await update("check");
  const install = await update("apply");
  expect(install).not.toBe(check);
  expect(await updateFor("agent-1")).toEqual({ check_update: false, apply_update: true });
  later(11);
  expect(await updateFor("agent-1")).toEqual({ check_update: false, apply_update: false });
  await update("check");
  expect(await updateFor("agent-1")).toEqual({ check_update: true, apply_update: false });
  await agent("agent-1", "report-update-status", { update_available: false });
  expect(state.db.rows("agent_requests").map((row) => row.status)).toEqual(["cancelled", "failed", "done"]);
});

it("an update nobody waits for any more is not started", async () => {
  await update("apply");
  later(6);
  expect(await updateFor("agent-1")).toEqual({ check_update: false, apply_update: false });
});

it("two restores wait for each other, each is handed out once, and each has its own answer", async () => {
  const [A, B] = [randomUUID(), randomUUID()];
  state.db.tables.assets = [A, B].map((id) => ({ id, relative_path: `art/${id}.ai`, filename: `${id}.ai`, is_deleted: false }));
  state.db.rpcs.dam_asset_path_candidates = ({ p_asset_id }) => [`old/${p_asset_id}.ai`];
  const snapshot = "GMT-05-2026.05.01-01.00.00";
  const restore = async (id: string) => (await admin("request-snapshot-restore", { asset_id: id, snapshot, source_path: `old/${id}.ai` })).body.request_id;
  const result = async (request_id: string) => (await admin("get-snapshot-restore-result", { request_id })).body.result;
  const first = await restore(A);
  later(1);
  const second = await restore(B);
  expect((await commandsFor("agent-1")).snapshot_restore).toEqual({ request_id: first, snapshot, source_path: `old/${A}.ai`, destination_dir: "art" });
  const restored = { ok: true, restored_relative_path: "art/restored.ai", size: 7 };
  await agent("agent-1", "report-snapshot-restore", { request_id: first, ...restored });
  expect(await result(first)).toEqual({ request_id: first, ...restored });
  expect((await commandsFor("agent-1")).snapshot_restore).toMatchObject({ request_id: second });
  later(11);
  expect((await commandsFor("agent-1")).snapshot_restore).toBeNull();
  expect(await result(second)).toMatchObject({ ok: false, error: expect.stringContaining("stopped before finishing") });
});
