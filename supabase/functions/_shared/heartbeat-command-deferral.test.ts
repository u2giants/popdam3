import { describe, expect, it, vi } from "vitest";
import { run } from "./heartbeat-test-harness.ts";

vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));

const nonce = "abcdef0123456789abcdef0123456789";
const request = () => ({ command_deferral: { nonce, expires_at: Date.now() + 60000 }, counters: { processed: 3 } });
describe("real heartbeat command deferral", () => {
  it("acknowledges exact nonce/expiry, keeps cloud config and heartbeat but consumes no commands", async () => {
    const body = request();
    const { response, writes, record } = await run(body);
    expect(response.command_deferral).toEqual(body.command_deferral);
    expect(response.commands).toEqual({});
    expect(response.config.windows_agent.nas_host).toBe("fixture-nas");
    const updates = writes.filter((x) => x.table === "agent_registrations");
    expect(updates).toHaveLength(1);
    expect(updates[0].payload.p_heartbeat_at).toBeTruthy();
    for (const flag of ["trigger_update", "force_restart", "force_apply_update", "force_stop_jobs"]) expect(record[flag]).toBe(true);
    expect(record.update_requested_by).toBe("admin");
    expect(writes.filter((x) => x.table === "admin_config")).toEqual([]);
  });
  it("gives agents only the models the POP Admin Portal allows", async () => {
    const assignments = [{ feature_key: "pdf_extraction", primary_model: "meta-direct/a", fallback_model: "z-ai/b" }];
    const old = { AI_TASK_MODELS: { pdf_extraction: "old/model" }, AI_MODEL_POOL: { openrouter: ["old/model", "z-ai/b"] } };
    const ai = async (allowed: string[]) =>
      (await run({}, "windows-render", old, { central: { assignments, pool: [{ provider_endpoint: "openrouter", allowed_model_ids: allowed }] } })).response
        .config.ai;
    const ticked = await ai(["z-ai/b"]);
    expect(ticked.ai_task_models).toMatchObject({ pdf_extraction: "meta-direct/a", pdf_extraction_fallback: "z-ai/b" });
    expect(ticked.model_pool).toEqual({ openrouter: ["z-ai/b"] });
    expect((await ai([])).ai_task_models.pdf_extraction_fallback).toBe("");
    expect((await run({}, "windows-render", old)).response.config.ai.model_pool).toBeNull();
  });
  it("restarts a finished PopSG PDF run after a later crawl, from the Windows agent only", async () => {
    const config = {
      POPSG_PDF_BACKFILL: { status: "completed", started_at: "2026-12-10T20:03:56Z", processed: 1 },
      STYLE_GUIDE_CRAWL_REQUEST: { status: "completed", completed_at: "2026-12-24T03:07:33Z" },
    };
    const restarts = async (agentType: string) => (await run({}, agentType, config)).writes.filter((x) => x.filters.key === "POPSG_PDF_BACKFILL");
    const [restart] = await restarts("windows-render");
    expect(restart.payload.value).toMatchObject({ status: "running", processed: 0, auto_started: true });
    expect(restart.filters["value->>status"]).toBe("completed");
    expect(await restarts("bridge")).toEqual([]);
  });
  it("does not claim stale audit preview during deferral", async () => {
    const { writes } = await run(request(), "windows-render", {
      COMPAT_AUDIT_REQUEST: null,
      COMPAT_AUDIT_PREVIEW_REQUEST: { status: "processing", claimed_at: "2000-01-01" },
    });
    expect(writes.filter((x) => x.action === "upsert")).toEqual([]);
  });
  it("next ordinary heartbeat delivers and clears retained one-shots and claims sample/audit", async () => {
    const { response, writes, record } = await run({});
    expect(response.command_deferral).toBeUndefined();
    expect(response.commands).toMatchObject({
      trigger_update: true,
      force_restart: true,
      force_apply_update: true,
      force_stop_jobs: true,
      repair_pairing_code: "fixture-code",
      trigger_pdf_text_sample: true,
      audit_compat_thumbnails: true,
    });
    expect(writes.filter((x) => x.action === "upsert").map((x) => x.payload.key)).toEqual(["PDF_TEXT_SAMPLE_REQUEST", "COMPAT_AUDIT_REQUEST"]);
    expect(writes.some((x) => x.action === "delete" && x.filters.key === "WINDOWS_REPAIR_CODE")).toBe(true);
    expect(writes.filter((x) => x.table === "agent_registrations")).toHaveLength(2);
    expect(record).toMatchObject({ trigger_update: false, force_restart: false, force_apply_update: false, force_stop_jobs: false });
    expect(record).not.toHaveProperty("update_requested_by");
    expect(record).not.toHaveProperty("update_requested_at");
  });
  it.each([null, [], {}, { nonce, expires_at: NaN }, { nonce, expires_at: Infinity }, { nonce, expires_at: "future" }, { nonce, expires_at: 0 }, {
    nonce,
    expires_at: Date.now() + 600000,
  }, { nonce: "bad", expires_at: Date.now() + 60000 }])("invalid deferral preserves ordinary command delivery: %j", async (command_deferral) => {
    const { response } = await run({ command_deferral });
    expect(response.command_deferral).toBeUndefined();
    expect(response.commands.trigger_update).toBe(true);
  });
  it("Bridge ignores a valid deferral and still claims its requested sample", async () => {
    const { response, writes } = await run(request(), "bridge", { PDF_TEXT_SAMPLE_REQUEST: { status: "pending", force_bridge: true, assets: [] } });
    expect(response.command_deferral).toBeUndefined();
    expect(response.commands.trigger_pdf_text_sample).toBe(true);
    expect(writes.some((x) => x.action === "upsert" && x.payload.key === "PDF_TEXT_SAMPLE_REQUEST")).toBe(true);
  });
});

it("prunes render retention once across consecutive heartbeats in the same warm instance", async () => {
  const { writes } = await run({}, "windows-render", {}, { repeats: 3 });
  expect(writes.filter((write) => write.table === "render_queue" && write.action === "delete")).toHaveLength(1);
});

it("re-checks a finished PDF backfill from the bridge when Windows cannot read, only over the run it saw", async () => {
  const completed_at = "2026-01-01T00:00:00.000Z";
  const { writes } = await run({}, "bridge", { PDF_BACKFILL: { status: "completed", completed_at } });
  const recheck = writes.filter((w) => w.table === "admin_config" && w.action === "update" && w.filters.key === "PDF_BACKFILL");
  expect(recheck).toHaveLength(1);
  expect(recheck[0].filters["value->>completed_at"]).toBe(completed_at);
  expect(recheck[0].payload.value.last_auto_check_at).toBeTruthy();
});
