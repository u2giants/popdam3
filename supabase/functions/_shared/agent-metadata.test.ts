import { beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { agentRecordFailure, changeAllAgentRecords } from "./agent-metadata.ts";
import {
  handleResetScanState,
  handleResumeScanning,
  handleSetAgentCommand,
  handleStopScan,
  handleTriggerAgentUpdate,
  handleTriggerScan,
} from "./admin-handlers/agent-handlers.ts";
import { serviceClient } from "./service-client.ts";

vi.mock("./service-client.ts", () => ({ serviceClient: vi.fn() }));
vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));

type Row = { id: string; agent_type?: string; metadata: Record<string, unknown> };

/**
 * One table of agents plus the one-step change function. `fail` makes every read or
 * write of it report a database error. `gone` lists agents removed after the list was
 * read: the list still shows them, but the change finds nothing.
 */
function database(rows: Row[], fail?: "read" | "write", gone: string[] = []) {
  const writes: string[] = [];
  const calls: Array<{ name: string; args: Record<string, any> }> = [];
  const down = { data: null, error: { message: "database unavailable" } };
  const from = (table: string) => {
    let write = false, id: unknown, agentType: unknown;
    const agents = table === "agent_registrations";
    const query: any = {
      select: () => query,
      maybeSingle: () => {
        const found = rows.find((r) => r.id === id) ?? null;
        return Promise.resolve(fail === "read" ? down : { data: found, error: null });
      },
      in: () => query,
      order: () => query,
      limit: () => query,
      update: () => (write = true, query),
      upsert: () => (write = true, query),
      delete: () => (write = true, query),
      eq: (key: string, value: unknown) => {
        if (key === "id") id = value;
        if (key === "agent_type") agentType = value;
        return query;
      },
      then: (resolve: (v: unknown) => unknown) => {
        if (agents && fail === (write ? "write" : "read")) return Promise.resolve(down).then(resolve);
        if (write) writes.push(table);
        const listed = rows.filter((r) => agentType === undefined || r.agent_type === agentType);
        return Promise.resolve({ data: write ? null : listed, error: null }).then(resolve);
      },
    };
    return query;
  };
  // Behaves like the shared-db function: named keys only, JSON in and out. A read
  // failure fails it too, since the change reads and writes the record in one step.
  const rpc = async (name: string, args: Record<string, any>) => {
    if (name === "enqueue_agent_request") return { data: [{ request_id: "request-1", created: false }], error: null };
    const payload = JSON.parse(JSON.stringify(args));
    calls.push({ name, args: payload });
    if (fail) return down;
    const row = gone.includes(payload.p_agent_id) ? undefined : rows.find((r) => r.id === payload.p_agent_id);
    if (!row) return { data: null, error: null };
    for (const key of payload.p_unset) delete row.metadata[key];
    Object.assign(row.metadata, payload.p_set);
    return { data: structuredClone(row.metadata), error: null };
  };
  vi.mocked(serviceClient).mockReturnValue({ from, rpc } as unknown as ReturnType<typeof serviceClient>);
  return { writes, calls };
}

const storedRecord = () => ({ scan_roots: ["/r"], health: "ok", force_stop: true, scan_abort: true, scan_requested: true });
const agent = (id = "agent-1"): Row => ({ id, agent_type: "windows-render", metadata: storedRecord() });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("agent record failures", () => {
  it("answers 500 with a plain message and logs the action and agent", async () => {
    const response = agentRecordFailure("heartbeat", "agent-1", { message: "secret detail" });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
    expect(vi.mocked(console.error).mock.calls[0][0]).toBe("[heartbeat] agent record failed for agent-1: secret detail");
  });

  const command = { agent_id: "agent-1", command: "force_restart" };

  it("set-agent-command reports a failed write", async () => {
    database([agent()], "write");
    expect((await handleSetAgentCommand(command, "admin")).status).toBe(500);
  });

  it("set-agent-command reports a failed read as 500, not as a missing agent", async () => {
    database([agent()], "read");
    expect((await handleSetAgentCommand(command, "admin")).status).toBe(500);
  });

  it("set-agent-command answers 404 for an unknown agent", async () => {
    const { writes } = database([]);
    expect((await handleSetAgentCommand(command, "admin")).status).toBe(404);
    expect(writes).toEqual([]);
  });

  it.each(["read", "write"] as const)("reports a failed %s from every all-agent action", async (fail) => {
    const { writes } = database([agent()], fail);
    expect((await handleTriggerScan({}, "admin")).status).toBe(500);
    expect((await handleResumeScanning()).status).toBe(500);
    expect((await handleTriggerAgentUpdate({ update_action: "apply", agent_type: "windows-render" }, "admin")).status).toBe(500);
    expect(writes).toEqual([]);
  });
});

describe("admin handlers change only their own keys", () => {
  it.each([
    ["trigger-scan", () => handleTriggerScan({}, "admin"), { scan_abort: false, force_stop: false }],
    ["stop-scan", () => handleStopScan({}, "admin"), { scan_requested: false, scan_abort: true, force_stop: true }],
    ["resume-scanning", () => handleResumeScanning(), { scan_abort: false, force_stop: false }],
    ["reset-scan-state", () => handleResetScanState(), { scan_abort: false, scan_requested: false, force_stop: false }],
    [
      "trigger-agent-update",
      () => handleTriggerAgentUpdate({ update_action: "apply", agent_type: "windows-render" }, "admin"),
      { trigger_update: true, update_requested_by: "admin", update_requested_at: expect.any(String) },
    ],
    [
      "set-agent-command",
      () => handleSetAgentCommand({ agent_id: "agent-1", command: "force_restart" }, "admin"),
      { force_restart: true, command_requested_by: "admin", command_requested_at: expect.any(String) },
    ],
  ])("%s sends exactly its own keys and keeps the rest of the record", async (_action, run, set) => {
    const rows = [agent()];
    const { calls } = database(rows);
    expect((await run()).status).toBe(200);
    expect(calls).toEqual([
      { name: "agent_registrations_apply_metadata", args: { p_agent_id: "agent-1", p_set: set, p_unset: [], p_heartbeat_at: null } },
    ]);
    expect(rows[0].metadata).toEqual({ ...storedRecord(), ...set });
    expect(rows[0].metadata.scan_roots).toEqual(["/r"]);
    expect(rows[0].metadata.health).toBe("ok");
  });

  it("skips an agent removed after the list was read", async () => {
    const rows = [agent("agent-1"), agent("agent-2")];
    const { calls } = database(rows, undefined, ["agent-1"]);
    expect((await handleResumeScanning()).status).toBe(200);
    expect(calls.map((call) => call.args.p_agent_id)).toEqual(["agent-1", "agent-2"]);
    expect(rows[1].metadata).toMatchObject({ scan_abort: false, force_stop: false });
  });

  it("changeAllAgentRecords filters by agent type and returns null when every change saved", async () => {
    const rows = [agent("renderer"), { id: "bridge", agent_type: "bridge", metadata: {} }];
    const { calls } = database(rows);
    expect(await changeAllAgentRecords(serviceClient(), "test", { set: { flag: true } }, "windows-render")).toBeNull();
    expect(calls.map((call) => call.args.p_agent_id)).toEqual(["renderer"]);
  });
});

// Detects a `.from("agent_registrations")` chain that writes an object containing `metadata`.
// The match stays inside one statement: `;` ends the search.
const WHOLE_RECORD_WRITE = /\.from\(\s*["']agent_registrations["']\s*\)[^;]*?\.(?:update|upsert|insert)\s*\(\s*\{[^;]*?\bmetadata\s*[:,}]/g;
const wholeRecordWrites = (text: string) => text.match(WHOLE_RECORD_WRITE) ?? [];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("no writer replaces the whole agent record", () => {
  it("the detector catches the old multi-line form and not statements that end first", () => {
    const oldForm = [
      "const { error } = await db",
      '  .from("agent_registrations")',
      "  .update({",
      "    metadata: {",
      "      ...meta,",
      "      scan_abort: false,",
      "    },",
      "  })",
      '  .eq("id", agentId);',
    ].join("\n");
    expect(wholeRecordWrites(oldForm)).toHaveLength(1);
    expect(wholeRecordWrites('await db.from("agent_registrations").select("id");\nawait db.from("other").update({ metadata: 1 });')).toEqual([]);
    expect(wholeRecordWrites('await db.from("agent_registrations").update({ last_heartbeat: now }).eq("id", id);')).toEqual([]);
  });

  it("no non-test source under supabase/functions has one", () => {
    const functionsDir = join(dirname(fileURLToPath(import.meta.url)), "..");
    const files = sourceFiles(functionsDir);
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((file) => wholeRecordWrites(readFileSync(file, "utf8")).length > 0);
    expect(offenders).toEqual([]);
  });
});
