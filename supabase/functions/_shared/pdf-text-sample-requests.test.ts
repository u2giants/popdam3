/** PDF text samples on the list of agent requests (#2107), through the real admin-api and agent-api. */
import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

const KEYS = { bridge: "synthetic-bridge", "windows-render": "synthetic-windows" };
type AgentType = keyof typeof KEYS;
const START = Date.parse("2026-01-01T12:00:00.000Z");
const MINUTE = 60_000;
const [A, B] = [randomUUID(), randomUUID()];
const file = (id: string) => ({ id, relative_path: `x/${id}.pdf`, filename: `${id}.pdf` });
const command = (id: string) => ({ trigger_pdf_text_sample: true, pdf_text_sample_assets: [file(id)] });
const result = (id: string) => ({ asset_id: id, filename: `${id}.pdf`, relative_path: `x/${id}.pdf`, extraction_method: "pdf_text", char_count: 4 });
const report = (id: string, more: Json = {}) => ({ processed: 1, total: 1, file_results: [{ filename: `${id}.pdf`, method: "pdf_text", chars: 4 }], ...more });

let agentApi: Handler;
let adminApi: Handler;

async function post(handler: Handler, headers: Record<string, string>, body: Json) {
  const response = await handler(
    new Request("https://example.test", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }),
  );
  return { status: response.status, body: await response.json() };
}
const admin = (action: string, body: Json = {}) => post(adminApi, { Authorization: "Bearer synthetic" }, { action, ...body });
const agent = (type: AgentType, action: string, body: Json = {}) => post(agentApi, { "x-agent-key": KEYS[type] }, { action, ...body });

/** The sample command in this agent's next check-in, or null. */
async function sampleFor(type: AgentType) {
  const { status, body } = await agent(type, "heartbeat", { agent_id: type, counters: {} });
  expect(status).toBe(200);
  const { trigger_pdf_text_sample, pdf_text_sample_assets } = body.commands;
  return trigger_pdf_text_sample ? { trigger_pdf_text_sample, pdf_text_sample_assets } : null;
}
const ask = async (id: string) => expect((await admin("trigger-pdf-text-sample", { asset_ids: [id] })).status).toBe(200);
const complete = (type: AgentType, id: string) => agent(type, "complete-pdf-text-sample", { results: [result(id)] });
const screen = async () => (await admin("get-pdf-text-samples")).body.request;
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * MINUTE);

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  await import("../agent-api/index.ts");
  agentApi = state.handler;
  await import("../admin-api/index.ts");
  adminApi = state.handler;
}, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
  state.db = new FailingDb({
    agent_registrations: Object.entries(KEYS).map(([type, key]) => ({
      id: type,
      agent_name: `Synthetic ${type}`,
      agent_type: type,
      agent_key_hash: createHash("sha256").update(key).digest("hex"),
      last_heartbeat: new Date(START).toISOString(),
      metadata: { health: { healthy: true }, version_info: { version: "1.0.0" } },
    })),
    admin_config: [{ key: "BRIDGE_LATEST_BUILD", value: { version: "1.0.0" } }],
    assets: [A, B].map((id) => ({ ...file(id), file_type: "pdf", is_deleted: false })),
  });
  state.db.rpcs.agent_registrations_apply_metadata = ({ p_agent_id, p_heartbeat_at, p_set }) => {
    const row = state.db.rows("agent_registrations").find((r) => r.id === p_agent_id)!;
    row.last_heartbeat = p_heartbeat_at ?? row.last_heartbeat;
    return Object.assign(row.metadata as Json, p_set);
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("two samples in a row", () => {
  it("keeps the second waiting while the first runs, then runs it", async () => {
    await ask(A);
    later(1);
    await ask(B);
    expect(await sampleFor("windows-render")).toEqual(command(A));
    expect(await sampleFor("windows-render")).toBeNull();
    expect(await screen()).toMatchObject({ status: "processing", claimed_by_agent_name: "Synthetic windows-render" });

    await complete("windows-render", A);
    expect(await screen()).toMatchObject({ status: "pending", requested_at: new Date(START + MINUTE).toISOString() });
    expect(await sampleFor("windows-render")).toEqual(command(B));
    await complete("windows-render", B);
    expect(await screen()).toMatchObject({ status: "completed", mode: "targeted", count: 1 });
    expect(await sampleFor("windows-render")).toBeNull();
  });

  it("waits as long as no agent is there", async () => {
    await ask(A);
    later(24 * 60);
    expect(await screen()).toMatchObject({ status: "pending" });
    expect(await sampleFor("windows-render")).toEqual(command(A));
  });
});

describe("an agent that stops", () => {
  it("offers the request again after 10 minutes without a message, not earlier", async () => {
    await ask(A);
    await sampleFor("windows-render");
    later(9);
    await agent("windows-render", "pdf-text-sample-progress", report(A));
    expect((await screen()).progress).toMatchObject({ processed: 1, total: 1 });
    later(9);
    expect(await sampleFor("windows-render")).toBeNull();
    later(1);
    expect(await screen()).toMatchObject({ status: "pending", claimed_by_agent_name: null });
    expect(await sampleFor("windows-render")).toEqual(command(A));
    expect((await screen()).status).toBe("processing");
  });

  it("reports the failure after three tries, and a new sample can start", async () => {
    await ask(A);
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await sampleFor("windows-render")).toEqual(command(A));
      later(10);
    }
    expect(await sampleFor("windows-render")).toBeNull();
    expect(await screen()).toMatchObject({ status: "error", error: "The agent stopped before finishing, 3 of 3 tries." });
    await ask(B);
    expect(await sampleFor("windows-render")).toEqual(command(B));
  });

  it("shows the agent's own error and does not run the sample again", async () => {
    await ask(A);
    await sampleFor("windows-render");
    await agent("windows-render", "pdf-text-sample-progress", report(A, { error: "disk full" }));
    expect(await screen()).toMatchObject({ status: "error", error: "disk full" });
    later(20);
    expect(await sampleFor("windows-render")).toBeNull();
  });
});

describe("a reset", () => {
  it("removes the request the screen shows, and the next one follows", async () => {
    await ask(A);
    later(1);
    await ask(B);
    expect((await admin("reset-pdf-text-sample")).status).toBe(200);
    expect(await sampleFor("windows-render")).toEqual(command(B));
    await admin("reset-pdf-text-sample");
    expect(await screen()).toBeNull();
    expect((await admin("reset-pdf-text-sample")).status).toBe(200);
  });

  it("messages about the reset request do not end the new one", async () => {
    await ask(A);
    await sampleFor("windows-render");
    await admin("reset-pdf-text-sample");
    await ask(B);
    expect(await sampleFor("windows-render")).toEqual(command(B));

    await agent("windows-render", "pdf-text-sample-progress", report(A, { error: "late" }));
    await complete("windows-render", A);
    expect(await screen()).toMatchObject({ status: "processing", progress: null });
    expect(state.db.writes.filter((write) => write.name === "bulk_insert_pdf_text_samples")).toHaveLength(0);
    // The busy agent passed over B, so B is offered again.
    later(10);
    expect(await sampleFor("windows-render")).toEqual(command(B));
  });
});

it("late results for only some of the new request's files do not end it", async () => {
  await ask(A);
  await sampleFor("windows-render");
  await admin("reset-pdf-text-sample");
  later(1);
  await admin("trigger-pdf-text-sample", { asset_ids: [A, B] });
  await sampleFor("windows-render");
  await complete("windows-render", A);
  expect((await screen()).status).toBe("processing");
  await agent("windows-render", "complete-pdf-text-sample", { results: [result(A), result(B)] });
  expect(await screen()).toMatchObject({ status: "completed", count: 2 });
});

it("late results from an agent that lost the request are not stored", async () => {
  await ask(A);
  await sampleFor("windows-render");
  later(10);
  state.db.rows("admin_config").push({ key: "WINDOWS_RENDER_POLICY", value: { mode: "fallback_only" } });
  expect(await sampleFor("bridge")).toEqual(command(A));
  await complete("windows-render", A);
  const stored = () => state.db.writes.filter((write) => write.name === "bulk_insert_pdf_text_samples").length;
  expect([stored(), (await screen()).status]).toEqual([0, "processing"]);
  await complete("bridge", A);
  expect([stored(), (await screen()).status]).toEqual([1, "completed"]);
});

it("a reset of a request that just ended leaves the next one alone", async () => {
  await ask(A);
  later(1);
  await ask(B);
  await sampleFor("windows-render");
  const { id } = await screen();
  await complete("windows-render", A);
  expect((await admin("reset-pdf-text-sample", { request_id: id })).status).toBe(200);
  expect(await sampleFor("windows-render")).toEqual(command(B));
});

describe("the choice between the agents", () => {
  const policy = (value: Json) => state.db.rows("admin_config").push({ key: "WINDOWS_RENDER_POLICY", value });

  it("leaves a sample to Windows, unless the policy selects the bridge", async () => {
    await ask(A);
    expect(await sampleFor("bridge")).toBeNull();
    policy({ mode: "fallback_only" });
    expect(await sampleFor("windows-render")).toBeNull();
    expect(await sampleFor("bridge")).toEqual(command(A));
  });

  it("gives it to the bridge when Windows must be healthy and is not", async () => {
    await ask(A);
    policy({ mode: "primary", require_windows_healthy: true });
    expect(await sampleFor("bridge")).toBeNull();
    later(6);
    expect(await sampleFor("bridge")).toEqual(command(A));
  });
});

it("a check-in still answers when the sample cannot be taken, and the next one gets it", async () => {
  await ask(A);
  state.db.fail("rpc", "claim_agent_requests");
  expect(await sampleFor("windows-render")).toBeNull();
  state.db.recover();
  expect(await sampleFor("windows-render")).toEqual(command(A));
});

it("a request that could not be saved or reset is reported", async () => {
  state.db.fail("rpc", "enqueue_agent_request");
  expect((await admin("trigger-pdf-text-sample", { asset_ids: [A] })).status).toBe(500);
  state.db.recover();
  await ask(A);
  state.db.fail("rpc", "cancel_agent_request");
  expect((await admin("reset-pdf-text-sample")).status).toBe(500);
});

it("paid transcription is only for the agent that holds the sample, and the files in it", async () => {
  const image_base64 = Buffer.from("\x89PNG\r\n\x1a\n\0", "latin1").toString("base64");
  const transcribe = async (type: AgentType, id: string) => (await agent(type, "transcribe-pdf-page", { asset_id: id, image_base64 })).body.error;
  const refused = "PDF transcription requires PDF work this agent is doing now";
  // Past the check. The model settings are not part of this test.
  const allowed = "PDF transcription settings could not be read";
  await ask(A);
  expect(await transcribe("windows-render", A)).toBe(refused);
  await sampleFor("windows-render");
  expect(await transcribe("windows-render", A)).toBe(allowed);
  expect(await transcribe("windows-render", B)).toBe(refused);
  expect(await transcribe("bridge", A)).toBe(refused);
  await complete("windows-render", A);
  expect(await transcribe("windows-render", A)).toBe(refused);
});

it("a sentinel scan does not start while a sample is open", async () => {
  await ask(A);
  expect((await admin("trigger-ai-sentinel-scan")).status).toBe(409);
  await sampleFor("windows-render");
  expect((await admin("trigger-ai-sentinel-scan")).status).toBe(409);
  await complete("windows-render", A);
  expect((await admin("trigger-ai-sentinel-scan")).status).not.toBe(409);
});
