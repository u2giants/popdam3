import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentRecordFailure } from "./agent-metadata.ts";
import { handleResumeScanning, handleSetAgentCommand, handleTriggerAgentUpdate, handleTriggerScan } from "./admin-handlers/agent-handlers.ts";
import { serviceClient } from "./service-client.ts";

vi.mock("./service-client.ts", () => ({ serviceClient: vi.fn() }));
vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));

type Row = { id: string; metadata: Record<string, unknown> };

/** One table of agents; `fail` makes every read or write of it report a database error. */
function database(rows: Row[], fail?: "read" | "write") {
  const writes: string[] = [];
  const down = { data: null, error: { message: "database unavailable" } };
  const from = (table: string) => {
    let write = false, id: unknown;
    const agents = table === "agent_registrations";
    const query: any = {
      select: () => query,
      maybeSingle: () => {
        const found = rows.find((r) => r.id === id) ?? null;
        return Promise.resolve(fail === "read" ? down : { data: found, error: null });
      },
      update: () => (write = true, query),
      upsert: () => (write = true, query),
      eq: (key: string, value: unknown) => (key === "id" && (id = value), query),
      then: (resolve: (v: unknown) => unknown) => {
        if (agents && fail === (write ? "write" : "read")) return Promise.resolve(down).then(resolve);
        if (write) writes.push(table);
        return Promise.resolve({ data: write ? null : rows, error: null }).then(resolve);
      },
    };
    return query;
  };
  vi.mocked(serviceClient).mockReturnValue({ from } as unknown as ReturnType<typeof serviceClient>);
  return writes;
}

const agent = (): Row => ({ id: "agent-1", metadata: { scan_roots: ["/r"], force_stop: true } });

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
    const writes = database([]);
    expect((await handleSetAgentCommand(command, "admin")).status).toBe(404);
    expect(writes).toEqual([]);
  });

  it.each(["read", "write"] as const)("reports a failed %s from every all-agent action", async (fail) => {
    const writes = database([agent()], fail);
    expect((await handleTriggerScan({}, "admin")).status).toBe(500);
    expect((await handleResumeScanning()).status).toBe(500);
    expect((await handleTriggerAgentUpdate({ update_action: "apply", agent_type: "windows-render" }, "admin")).status).toBe(500);
    expect(writes).toEqual([]);
  });
});
