import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { requiredAuth } from "../admin-action-access.ts";
import { serviceClient } from "../service-client.ts";
import { handleRunQuery } from "./run-query-handler.ts";

vi.mock("../http.ts", () => ({
  json: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  err: (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status }),
}));
vi.mock("../service-client.ts", () => ({ serviceClient: vi.fn() }));

const rpc = vi.fn();
const run = async (sql: unknown) => {
  const res = await handleRunQuery({ sql });
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: [], error: null });
  vi.mocked(serviceClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof serviceClient>);
});

describe("run-query calls the inspector function and returns database errors", () => {
  it("sends the trimmed text to the inspector function only", async () => {
    rpc.mockResolvedValue({ data: [{ n: 1 }, { n: 2 }], error: null });
    expect(await run("  SELECT n FROM assets;; ")).toEqual({
      status: 200,
      body: { ok: true, rows: [{ n: 1 }, { n: 2 }], count: 2 },
    });
    expect(rpc.mock.calls).toEqual([["popdam_inspector_query", { query_text: "SELECT n FROM assets" }]]);
  });

  it("does not refuse a harmless read because of a word inside it", async () => {
    expect((await run("SELECT id FROM assets WHERE filename ILIKE '%drop update%'")).status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("answers a missing or non-SELECT query without calling the database", async () => {
    for (const sql of ["", "   ", undefined, 5]) {
      expect((await run(sql)).body.error).toBe("Missing required field: sql");
    }
    expect(await run("UPDATE assets SET filename = 'x'")).toEqual({
      status: 400,
      body: { ok: false, error: "Only SELECT queries are allowed" },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("says when a table is not available and keeps the database's own words", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied for table profiles" } });
    const { status, body } = await run("SELECT * FROM profiles");
    expect(status).toBe(400);
    expect(body.error).toContain("Not available in the Database Inspector");
    expect(body.error).toContain("permission denied for table profiles");
  });

  it("returns any other database error text", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "25006", message: "not allowed in a read-only transaction" } });
    expect(await run("SELECT 1")).toEqual({
      status: 400,
      body: { ok: false, error: "Query failed: not allowed in a read-only transaction" },
    });
  });

  it("reports a time-out as 408, an HTML reply as 502 and a lost connection as 500", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "canceling statement" } });
    const slow = await run("SELECT 1");
    expect([slow.status, slow.body.code]).toEqual([408, "statement_timeout"]);
    rpc.mockResolvedValue({ data: null, error: { message: "<html>Bad gateway</html>" } });
    expect((await run("SELECT 1")).status).toBe(502);
    rpc.mockRejectedValue(new Error("network down"));
    expect((await run("SELECT 1")).status).toBe(500);
  });

  it("stays admin-only, and admin-api itself runs no SQL", () => {
    expect(requiredAuth("run-query")).toBe("admin");
    const index = readFileSync(new URL("../../admin-api/index.ts", import.meta.url), "utf8");
    expect(index).not.toContain("execute_readonly_query");
  });
});
