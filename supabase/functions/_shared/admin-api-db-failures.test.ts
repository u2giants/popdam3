import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FailingDb } from "./failing-db-harness.ts";

// The actions written in admin-api/index.ts itself, with a database that can fail (#2054).
const state = vi.hoisted(() => ({
  db: null as unknown as FailingDb,
  handler: null as unknown as (request: Request) => Promise<Response>,
  emailOk: true,
  signInFault: "",
}));
vi.mock("./http-server.ts", () => ({ serve: (handler: typeof state.handler) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));
vi.mock(
  "./brevo.ts",
  () => ({ buildInviteHtml: () => "", sendBrevoEmail: () => Promise.resolve(state.emailOk ? { ok: true } : { ok: false, error: "refused" }) }),
);
vi.mock("./admin-auth.ts", () => ({
  authenticateUser: () => Promise.resolve({ ok: true, userId: "user-1", via: "jwt" }),
  requireAdmin: () => state.signInFault ? Promise.reject(new Error(state.signInFault)) : Promise.resolve({ ok: true, userId: "user-1", via: "jwt" }),
}));
vi.mock("./invite-revocation.ts", () => ({ findAccountIdsByEmail: () => Promise.resolve([]), revokeInvitation: vi.fn() }));

const database = (tables: Record<string, Record<string, unknown>[]> = {}) => state.db = new FailingDb(tables);
const settings = (values: Record<string, unknown>) => ({ admin_config: Object.entries(values).map(([key, value]) => ({ key, value })) });
const old = "2026-01-01T00:00:00.000Z";

async function call(action: string, body: Record<string, unknown> = {}) {
  const response = await state.handler(
    new Request("https://example.test/admin-api", {
      method: "POST",
      headers: { Authorization: "Bearer synthetic", "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  const text = await response.text();
  expect(text).not.toContain("secret-row");
  return { status: response.status, body: JSON.parse(text) };
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "synthetic" } });
  await import("../admin-api/index.ts");
});
beforeEach(() => {
  state.emailOk = true;
  state.signInFault = "";
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it("does not show a fault of the sign-in check, because the caller is not yet known", async () => {
  state.signInFault = "internal detail";
  const answer = await call("list-agents");
  expect(answer.status).toBe(500);
  expect(answer.body.error).toMatch(/^Something went wrong\. Please try again\. Reference: /);
});

describe("admin sentinel actions report failed writes", () => {
  const tables = () => ({
    assets: [{ id: "a", relative_path: "x/a.ai" }],
    pdf_text_samples: [{ id: "s", asset_id: "a" }],
  });

  it("a snooze that was not saved keeps the file on the list", async () => {
    const db = database(tables()).fail("upsert", "scanner_ai_ignores");
    expect((await call("snooze-ai-sentinel", { asset_ids: ["a"] })).status).toBe(500);
    expect(db.rows("pdf_text_samples")).toHaveLength(1);
    db.recover();
    expect((await call("snooze-ai-sentinel", { asset_ids: ["a"] })).status).toBe(200);
    expect(db.rows("pdf_text_samples")).toHaveLength(0);
    expect(db.rows("scanner_ai_ignores")[0]).toMatchObject({ relative_path: "x/a.ai", reason: "snooze" });
  });

  it("reports a list entry that could not be removed", async () => {
    database(tables()).fail("delete", "pdf_text_samples");
    expect((await call("snooze-ai-sentinel", { asset_ids: ["a"] })).status).toBe(500);
  });
});

describe("PDF text runs", () => {
  const running = { status: "running", processed: 7, total: 9 };

  it("a failed count does not record the run as completed", async () => {
    const db = database().fail("rpc", "count_pdf_backfill_remaining");
    expect((await call("trigger-pdf-backfill")).status).toBe(500);
    expect(db.config("PDF_BACKFILL")).toBeUndefined();
    db.recover();
    db.rpcs.count_pdf_backfill_remaining = () => 4;
    expect((await call("trigger-pdf-backfill")).body.total).toBe(4);
    expect(db.config("PDF_BACKFILL")).toMatchObject({ status: "running", total: 4 });
  });

  it.each([
    ["pause-pdf-backfill", "PDF_BACKFILL", "paused"],
    ["resume-pdf-backfill", "PDF_BACKFILL", "running"],
    ["pause-popsg-pdf-backfill", "POPSG_PDF_BACKFILL", "paused"],
  ])("%s keeps the run's figures when they cannot be read", async (action, key, status) => {
    const db = database(settings({ [key]: running })).fail("select", "admin_config", key);
    expect((await call(action)).status).toBe(500);
    expect(db.config(key)).toEqual(running);
    db.recover();
    expect((await call(action)).status).toBe(200);
    expect(db.config(key)).toMatchObject({ status, processed: 7, total: 9 });
  });

  it("the PopSG run does not start while it is unknown whether the PopDAM run is going", async () => {
    const db = database(settings({ PDF_BACKFILL: running })).fail("select", "admin_config", "PDF_BACKFILL");
    expect((await call("trigger-popsg-pdf-backfill")).status).toBe(500);
    expect(db.config("POPSG_PDF_BACKFILL")).toBeUndefined();
    db.recover();
    expect((await call("trigger-popsg-pdf-backfill")).status).toBe(409);
  });

  it("the status leaves out a number it could not count, and does not finish the run", async () => {
    const db = database(settings({ PDF_BACKFILL: running })).fail("rpc", "count_pdf_backfill_remaining");
    expect((await call("get-pdf-backfill-status")).body).toMatchObject({ remaining_count: null, backfill: { status: "running" } });
    expect(db.config("PDF_BACKFILL")).toEqual(running);
  });
});

describe("PDF samples", () => {
  it("a waiting request keeps waiting, however long no agent takes it", async () => {
    const db = database({
      ...settings({}),
      agent_requests: [{ id: "r1", kind: "PDF_TEXT_SAMPLE", status: "waiting", payload: { mode: "sample", assets: [] }, created_at: old }],
    });
    const { body } = await call("get-pdf-text-samples");
    expect(body.request).toMatchObject({ status: "pending", mode: "sample", requested_at: old, claimed_by_agent_name: null });
    expect(db.rows("agent_requests")[0].status).toBe("waiting");
  });

  it("shows the thumbnails of a long list", async () => {
    const ids = Array.from({ length: 300 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    database({
      pdf_text_samples: ids.map((id) => ({ id: `s-${id}`, asset_id: id, extracted_text: "" })),
      assets: ids.map((id) => ({ id, relative_path: `x/${id}.pdf`, file_type: "pdf", thumbnail_url: `t-${id}` })),
    });
    const { samples } = (await call("get-pdf-text-samples")).body;
    expect(samples).toHaveLength(300);
    expect(samples.every((s: { asset_id: string; thumbnail_url: string }) => s.thumbnail_url === `t-${s.asset_id}`)).toBe(true);
  });
});

describe("invitations and jobs", () => {
  const invite = { email: "person@example.test", role: "user" };

  it("does not invite someone when the earlier invitations cannot be read", async () => {
    const db = database().fail("select", "invitations");
    expect((await call("invite-user", invite)).status).toBe(500);
    expect(db.rows("invitations")).toEqual([]);
  });

  it("says so when an invitation that was not sent could not be withdrawn", async () => {
    state.emailOk = false;
    database().fail("delete", "invitations");
    expect((await call("invite-user", invite)).body.error).toContain("still listed as pending");
  });

  it("does not start a job when the running jobs cannot be read", async () => {
    const db = database().fail("select", "admin_config", "BULK_OPERATIONS");
    expect((await call("update-bulk-op", { op_key: "ai-tag", op_state: { status: "queued" } })).status).toBe(500);
    expect(db.writes).toEqual([]);
  });

  const transition = {
    op_key: "tag-popsg-files",
    op_state: { status: "running", run_id: "new" },
    only_if_status: "interrupted",
    only_if_run_id: "old",
    only_if_state_revision: 459,
  };
  it.each([
    { only_if_run_id: undefined },
    { only_if_state_revision: undefined },
    { only_if_state_revision: -1 },
    { only_if_state_revision: 1.5 },
    { expected_revision: 460 },
    { only_if_status: "queued" },
    { op_key: "ai-tag" },
  ])("rejects incomplete or inconsistent protected conditions %j", async (change) => {
    const db = database(settings({ BULK_OPERATIONS: {} }));
    expect((await call("update-bulk-op", { ...transition, ...change })).status).toBe(400);
    expect(db.writes).toEqual([]);
  });
  it.each(["running", "interrupted"])("forwards both guards for %s and refuses stale results", async (status) => {
    const db = database(settings({ BULK_OPERATIONS: {} }));
    const saved: unknown[] = [];
    db.rpcs.update_popsg_tag_run = (args: unknown) => (saved.push(args), { ok: false, reason: "run_conflict" });
    const op_state = { status, run_id: status === "running" ? "new" : "old" };
    const only_if_status = status === "running" ? "interrupted" : "running";
    expect((await call("update-bulk-op", { ...transition, op_state, only_if_status })).status).toBe(409);
    expect(saved).toEqual([{
      p_op_key: transition.op_key,
      p_op_state: op_state,
      p_only_if_status: only_if_status,
      p_expected_revision: 459,
      p_expected_run_id: "old",
    }]);
  });

  it.each([
    ["cleanup-mega-group-tags", "ai-tag-all"],
    ["relink-orphaned-assets", "rich-pdf-extract"],
    ["erp-enrichment", "backfill-sku-names"],
  ])("%s can wait in the queue but not start while %s runs (#2515)", async (job, running) => {
    const db = database(settings({ BULK_OPERATIONS: { [running]: { status: "running" } } }));
    const saved: unknown[] = [];
    db.rpcs.update_bulk_operation = (args: unknown) => (saved.push(args), {});
    expect((await call("update-bulk-op", { op_key: job, op_state: { status: "running" } })).status).toBe(409);
    expect(saved).toEqual([]);
    expect((await call("update-bulk-op", { op_key: job, op_state: { status: "queued" } })).status).toBe(200);
    expect(saved).toHaveLength(1);
  });

  it("answers 404 only for a bake-off that does not exist", async () => {
    const db = database().fail("select", "ai_tag_bakeoff_runs");
    expect((await call("get-ai-tag-bakeoff-run", { run_id: "r" })).status).toBe(500);
    db.recover();
    expect((await call("get-ai-tag-bakeoff-run", { run_id: "r" })).status).toBe(404);
  });

  it.each(
    [
      ["get-latest-agent-build", "select", "admin_config"],
      ["trigger-style-guide-crawl", "rpc", "enqueue_agent_request"],
      ["get-style-guide-crawl-status", "select", "style_guide_crawl_runs"],
      ["get-style-guide-crawl-status", "select", "style_guide_files"],
      ["get-popsg-pdf-backfill-status", "select", "style_guide_files"],
    ] as const,
  )("%s reports a failed %s on %s", async (action, op, table) => {
    const db = database().fail(op, table);
    expect((await call(action)).status).toBe(500);
    db.recover();
    expect((await call(action)).status).toBe(200);
  });
});
