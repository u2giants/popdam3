import { describe, expect, it } from "vitest";
import { run, sendToAgentApi } from "./heartbeat-test-harness.ts";

// Runs the real update routes of agent-api; only the database client is replaced.
function api(build: unknown) {
  const saved: Array<{ value: Record<string, unknown> }> = [];
  const db = {
    from: (table: string) => {
      const query: any = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({
          data: table === "agent_registrations" ? { id: "agent-1", agent_name: "fixture", agent_type: "windows-render" } : build ? { value: build } : null,
          error: null,
        }),
        upsert: async (row: { value: Record<string, unknown> }) => (saved.push(row), { error: null }),
      };
      return query;
    },
  };
  const send = async (action: string, body: Record<string, unknown> = {}) => {
    const answer = await sendToAgentApi(db, { ...body, action });
    return { status: answer.status, ...await answer.json() };
  };
  return { send, saved };
}

describe("what the Windows agent runs on (#2184)", () => {
  it("passes the release's runtime id to the agent, and null when the release has none", async () => {
    const release = { version: "1.2.0", download_url: "https://example.test/x.zip", checksum_sha256: "c" };
    expect(await api({ ...release, runtime_id: "abc" }).send("get-latest-build")).toMatchObject({ latest_version: "1.2.0", runtime_id: "abc" });
    expect(await api(release).send("get-latest-build")).toMatchObject({ latest_version: "1.2.0", runtime_id: null });
  });

  it("accepts the report that an update needs the installer", async () => {
    const { send, saved } = api(null);
    const report = { status: "installer_required", old_version: "1.0.0", new_version: "1.2.0", error: "This update needs the installer" };
    expect(await send("report-update-status", report)).toEqual({ status: 200, ok: true });
    expect(saved[0].value).toMatchObject({ ...report, agent_id: "agent-1" });
    expect(await send("report-update-status", { status: "other" })).toMatchObject({ status: 400 });
  });

  it("stores the runtime the agent reports in its heartbeat", async () => {
    const runtime = { runtime_id: "abc", node_version: "24.1.0", installer_needed: true };
    const { record } = await run({ counters: {}, version_info: { version: "1.0.0", ...runtime } });
    expect(record.version_info).toMatchObject(runtime);
    const older = await run({ counters: {}, version_info: { version: "1.0.0" } });
    expect(older.record.version_info).toMatchObject({ runtime_id: null, node_version: null, installer_needed: null });
  });
});
