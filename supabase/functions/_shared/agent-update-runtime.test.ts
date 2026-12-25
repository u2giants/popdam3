import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { run } from "./heartbeat-test-harness.ts";

vi.mock("./http-server.ts", () => ({ serve: vi.fn() }));

// Runs the real update routes of agent-api/index.ts; only the database client is replaced.
const source = readFileSync(new URL("../agent-api/index.ts", import.meta.url), "utf8");
const routes = source.slice(source.indexOf("const UPDATE_STATUS_STRING_FIELDS"), source.indexOf("// ── Route: pair ("));
const { outputText } = ts.transpileModule(routes, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });

function api(build: unknown) {
  const saved: Array<{ value: Record<string, unknown> }> = [];
  const query: any = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: build ? { value: build } : null, error: null }),
    upsert: async (row: { value: Record<string, unknown> }) => (saved.push(row), { error: null }),
  };
  const handlers = new Function("serviceClient", "optionalString", "json", "err", `${outputText}; return { handleGetLatestBuild, handleReportUpdateStatus };`)(
    () => ({ from: () => query }),
    (body: Record<string, unknown>, key: string) => body[key] ?? null,
    (value: unknown) => value,
    (message: string, status: number) => ({ error: message, status }),
  );
  return { ...handlers, saved };
}

describe("what the Windows agent runs on (#2184)", () => {
  it("passes the release's runtime id to the agent, and null when the release has none", async () => {
    const release = { version: "1.2.0", download_url: "https://example.test/x.zip", checksum_sha256: "c" };
    expect(await api({ ...release, runtime_id: "abc" }).handleGetLatestBuild({}, "")).toMatchObject({ latest_version: "1.2.0", runtime_id: "abc" });
    expect(await api(release).handleGetLatestBuild({}, "")).toMatchObject({ latest_version: "1.2.0", runtime_id: null });
  });

  it("accepts the report that an update needs the installer", async () => {
    const { handleReportUpdateStatus, saved } = api(null);
    const report = { status: "installer_required", old_version: "1.0.0", new_version: "1.2.0", error: "This update needs the installer" };
    expect(await handleReportUpdateStatus(report, "agent-1", "windows-render")).toEqual({ ok: true });
    expect(saved[0].value).toMatchObject({ ...report, agent_id: "agent-1" });
    expect(await handleReportUpdateStatus({ status: "other" }, "agent-1", "windows-render")).toMatchObject({ status: 400 });
  });

  it("stores the runtime the agent reports in its heartbeat", async () => {
    const runtime = { runtime_id: "abc", node_version: "24.1.0", installer_needed: true };
    const { record } = await run({ counters: {}, version_info: { version: "1.0.0", ...runtime } });
    expect(record.version_info).toMatchObject(runtime);
    const older = await run({ counters: {}, version_info: { version: "1.0.0" } });
    expect(older.record.version_info).toMatchObject({ runtime_id: null, node_version: null, installer_needed: null });
  });
});
