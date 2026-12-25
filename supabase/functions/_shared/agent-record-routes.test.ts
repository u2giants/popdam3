import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Runs the actual agent router with the real agent-metadata and scan-history code.
// Only the database client, the key hash and the HTTP helpers are replaced.
function routerFixture() {
  const agentId = "00000000-0000-4000-8000-000000000001";
  const key = "synthetic-agent-key";
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  const writes: string[] = [];
  const rpcCalls: Array<{ name: string; params: Record<string, unknown> }> = [];
  let handler: (request: Request) => Promise<Response>;

  // Every query answers "no rows" except the agent lookup that authenticates the key.
  const table = (name: string) => {
    let keyHash: unknown;
    const query: any = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        if (column === "agent_key_hash") keyHash = value;
        return query;
      },
      maybeSingle: () => query,
      upsert: () => (writes.push(`${name}.upsert`), query),
      update: () => (writes.push(`${name}.update`), query),
      insert: () => (writes.push(`${name}.insert`), query),
      then: (resolve: (value: unknown) => unknown) => {
        const agent = name === "agent_registrations" && keyHash === hash(key) ? { id: agentId, agent_name: "Synthetic", agent_type: "windows-render" } : null;
        return Promise.resolve({ data: agent, error: null }).then(resolve);
      },
    };
    return query;
  };
  const client = {
    from: table,
    async rpc(name: string, params: Record<string, unknown>) {
      rpcCalls.push({ name, params: JSON.parse(JSON.stringify(params)) });
      return { data: {}, error: null };
    },
  };
  const http = {
    corsServe(callback: (request: Request) => Promise<Response>) {
      handler = callback;
    },
    json: (value: unknown) => Response.json(value),
    err: (message: string, status = 400) => Response.json({ error: message }, { status }),
  };
  const compile = (text: string) =>
    ts.transpileModule(text, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  const load = (file: string, require: (name: string) => unknown) => {
    const exports: Record<string, unknown> = {};
    runInNewContext(compile(readFileSync(new URL(file, import.meta.url), "utf8")), { exports, require, Response, console });
    return exports;
  };
  const validators = load("./validators.ts", () => ({}));
  const scanHistory = load("./scan-history.ts", () => ({}));
  const dbResult = load("./db-result.ts", () => ({}));
  const agentMetadata = load("./agent-metadata.ts", (name: string) => {
    if (name.endsWith("/http.ts")) return http;
    throw new Error(`Unexpected dependency ${name}`);
  });

  const require = (name: string): unknown => {
    if (name.endsWith("/http.ts")) return http;
    if (name.endsWith("/service-client.ts")) return { serviceClient: () => client };
    if (name.endsWith("/crypto.ts")) return { sha256Hex: async (value: string) => hash(value) };
    if (name.endsWith("/validators.ts")) return validators;
    if (name.endsWith("/scan-history.ts")) return scanHistory;
    if (name.endsWith("/db-result.ts")) return dbResult;
    if (name.endsWith("/agent-metadata.ts")) return agentMetadata;
    return new Proxy({}, {
      get(_target, property) {
        throw new Error(`Unexpected dependency ${name}:${String(property)}`);
      },
    });
  };
  const source = readFileSync(new URL("../agent-api/index.ts", import.meta.url), "utf8");
  runInNewContext(compile(source), {
    exports: {},
    require,
    Request,
    Response,
    URL,
    Date,
    Deno: { env: { get: () => undefined } },
    console: { warn() {}, error() {}, log() {} },
  });
  return {
    agentId,
    writes,
    rpcCalls,
    request: (body: Record<string, unknown>) =>
      handler(
        new Request("http://localhost/functions/v1/agent-api", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-agent-key": key },
          body: JSON.stringify(body),
        }),
      ),
  };
}

const applyMetadata = (agentId: string, set: Record<string, unknown>) => ({
  name: "agent_registrations_apply_metadata",
  params: { p_agent_id: agentId, p_set: set, p_unset: [], p_heartbeat_at: null },
});

describe("agent router changes only the keys each route owns", () => {
  it("set-scan-roots rejects a non-list without writing", async () => {
    const fixture = routerFixture();
    const response = await fixture.request({ action: "set-scan-roots", scan_roots: "D:/scans" });
    expect(response.status).toBe(400);
    expect(fixture.rpcCalls).toEqual([]);
    expect(fixture.writes).toEqual([]);
  });

  it("set-scan-roots writes only scan_roots", async () => {
    const fixture = routerFixture();
    const response = await fixture.request({ action: "set-scan-roots", scan_roots: ["D:/scans"] });
    expect(response.status).toBe(200);
    expect(fixture.rpcCalls).toEqual([applyMetadata(fixture.agentId, { scan_roots: ["D:/scans"] })]);
    expect(fixture.writes).toEqual([]);
  });

  it("a terminal scan-progress clears only the two stop flags", async () => {
    const fixture = routerFixture();
    const response = await fixture.request({
      action: "scan-progress",
      session_id: "session-1",
      status: "completed",
      counters: { files_checked: 3 },
    });
    expect(response.status).toBe(200);
    expect(fixture.rpcCalls).toEqual([applyMetadata(fixture.agentId, { scan_abort: false, force_stop: false })]);
    expect(fixture.writes.filter((write) => write.startsWith("agent_registrations"))).toEqual([]);
  });
});
