/** The search for older copies on the list of agent requests (#2107), through the real admin-api and agent-api. */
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

const KEYS = { "agent-1": "synthetic-bridge-1", "agent-2": "synthetic-bridge-2" };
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
      agent_type: "bridge",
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
