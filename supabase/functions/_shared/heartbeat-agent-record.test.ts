import { beforeEach, describe, expect, it, vi } from "vitest";
import { run } from "./heartbeat-test-harness.ts";

vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));

const idle = { trigger_update: false, force_restart: false, force_apply_update: false, force_stop_jobs: false };
const windowsReport = {
  counters: {},
  health: { healthy: true, nasHealthy: true },
  version_info: { version: "1.0.0" },
  log_tail: ["line"],
  ocr_indra: { state: "ready" },
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

// The heartbeat shares the agent status record with every administrator command (#2053).
describe("heartbeat and the agent status record", () => {
  it("heartbeat does not write when the agent read fails", async () => {
    const { response, writes } = await run({ counters: {} }, "windows-render", {}, { failRead: 1 });
    expect(response.status).toBe(500);
    expect(writes).toEqual([]);
  });

  it("answers 404 and writes nothing when the agent does not exist", async () => {
    const { response, writes } = await run({ counters: {} }, "windows-render", {}, { missingAgent: true });
    expect(response.status).toBe(404);
    expect(writes).toEqual([]);
  });

  it("heartbeat writes only its own keys", async () => {
    const { writes, record } = await run(windowsReport, "windows-render", {}, { stored: { ...idle, scan_roots: ["/r"], force_stop: false } });
    const [save, ...more] = writes.filter((w) => w.table === "agent_registrations");
    expect(more).toEqual([]);
    expect(Object.keys(save.payload.p_set).sort()).toEqual([
      "counter_history",
      "health",
      "last_counters",
      "last_error",
      "last_error_at",
      "log_tail",
      "ocr_indra",
      "version_info",
    ]);
    expect(save.payload.p_unset).toEqual([]);
    expect(record.scan_roots).toEqual(["/r"]);
  });

  // Screens judge an agent offline from the last saved heartbeat, 2 minutes at the earliest.
  // Saving fewer of them would report a working agent offline (shared-db#8159).
  it("a stopped worker is still reported offline on time: every heartbeat is saved, also an unchanged one", async () => {
    const saves = async () => {
      const before = Date.now();
      const { writes } = await run(windowsReport, "windows-render", {}, { stored: { ...idle } });
      const [save] = writes.filter((w) => w.table === "agent_registrations");
      expect(Date.parse(save.payload.p_heartbeat_at)).toBeGreaterThanOrEqual(before);
    };
    await saves();
    await saves();
  });

  it("heartbeat keeps sections the agent did not report", async () => {
    const stored = {
      ...idle,
      last_counters: { files: 3 },
      health: { healthy: true },
      diagnostics: { root: "ok" },
      version_info: { version: "1.0.0" },
      log_tail: ["old"],
      ocr_indra: { state: "ready" },
    };
    const { record } = await run({}, "bridge", {}, { stored });
    expect(record).toMatchObject(stored);
  });

  it("keeps the deployed time until the version changes", async () => {
    const deployedAt = "2026-01-01T00:00:00.000Z";
    const stored = { ...idle, version_info: { version: "1.0.0", deployed_at: deployedAt } };
    const same = await run(windowsReport, "windows-render", {}, { stored });
    expect(same.record.version_info).toMatchObject({ deployed_at: deployedAt });
    const newer = await run({ ...windowsReport, version_info: { version: "1.0.1" } }, "windows-render", {}, { stored });
    expect(newer.record.version_info).not.toMatchObject({ deployed_at: deployedAt });
  });

  it("a command set during a heartbeat survives", async () => {
    // An administrator presses Restart just after the heartbeat saved its report.
    const press = (n: number, record: Record<string, unknown>) => {
      if (n === 1) Object.assign(record, { force_restart: true, command_requested_by: "admin" });
    };
    const first = await run(windowsReport, "windows-render", {}, { stored: { ...idle, trigger_update: true }, afterWrite: press });
    expect(first.response.commands).toMatchObject({ trigger_update: true, force_restart: false });
    expect(first.record).toMatchObject({ trigger_update: false, force_restart: true, command_requested_by: "admin" });

    const next = await run(windowsReport, "windows-render", {}, { stored: first.record });
    expect(next.response.commands).toMatchObject({ trigger_update: false, force_restart: true });
    expect(next.record.force_restart).toBe(false);
  });

  it("starts a requested scan, but not on a stopped agent or while it scans already", async () => {
    const commands = async (stored: Record<string, unknown>, progress: Record<string, unknown> = {}) =>
      (await run({}, "bridge", { SCAN_PROGRESS: progress }, { scan: "scan-1", stored: { ...idle, ...stored } })).response.commands;
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    const started = { force_scan: true, scan_session_id: "scan-1" };
    const waits = { force_scan: false, scan_session_id: null };
    expect(await commands({})).toMatchObject(started);
    expect(await commands({ scan_abort: true, force_stop: true })).toMatchObject({ ...waits, abort_scan: true });
    expect(await commands({}, { status: "running", updated_at: ago(1) })).toMatchObject(waits);
    expect(await commands({}, { status: "running", updated_at: ago(4) })).toMatchObject(started);
    expect(await commands({}, { status: "completed", updated_at: ago(1) })).toMatchObject(started);
  });

  it("a Stop pressed while a scan is being started survives", async () => {
    const { response, record } = await run({}, "bridge", {}, {
      scan: "scan-1",
      stored: { ...idle, trigger_update: true },
      afterWrite: (n, stored) => {
        if (n === 1) Object.assign(stored, { scan_abort: true, force_stop: true });
      },
    });
    expect(response.commands.force_scan).toBe(true);
    expect(record.force_stop).toBe(true);
    const next = await run({}, "bridge", {}, { stored: record });
    expect(next.response.commands.abort_scan).toBe(true);
  });

  it("answers 500 when saving the report fails", async () => {
    const { response, writes } = await run(windowsReport, "windows-render", {}, { failWrite: 1 });
    expect(response.status).toBe(500);
    expect(writes).toEqual([]);
  });

  it("consumes no command or request when clearing the delivered commands fails", async () => {
    const { response, writes, record } = await run(windowsReport, "windows-render", {}, { failWrite: 2 });
    expect(response.status).toBe(500);
    expect(record).toMatchObject({ trigger_update: true, force_restart: true, force_apply_update: true, force_stop_jobs: true });
    expect(writes.filter((w) => w.table === "admin_config")).toEqual([]);
  });
});
