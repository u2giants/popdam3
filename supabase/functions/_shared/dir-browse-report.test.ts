import { describe, expect, it } from "vitest";
import { storeDirBrowseReport } from "./dir-browse-report.ts";
import type { ServiceClient } from "./service-client.ts";

type Value = Record<string, unknown>;

function config(request: Value) {
  const store: Record<string, Value> = { DIR_BROWSE_REQUEST: request, DIR_BROWSE_RESULT: { request_id: "before" } };
  const db = {
    from: () => ({
      upsert: (row: { key: string; value: Value }) => {
        store[row.key] = row.value;
        return Promise.resolve({ error: null });
      },
      update: (patch: { value: Value }) => {
        const filters: Array<[string, unknown]> = [];
        const api = {
          eq: (column: string, value: unknown) => {
            filters.push([column, value]);
            return api;
          },
          select: () => {
            const key = String(filters.find(([c]) => c === "key")?.[1]);
            const hit = filters.every(([c, v]) => c === "key" || store[key][c.replace("value->>", "")] === v);
            if (hit) store[key] = patch.value;
            return Promise.resolve({ data: hit ? [{ key }] : [], error: null });
          },
        };
        return api;
      },
    }),
  } as unknown as ServiceClient;
  return { store, db };
}

const report = (requestId: string) => ({ requestId, path: "/nas", entries: [{ name: requestId, is_dir: true }], error: null });

describe("storeDirBrowseReport (#468)", () => {
  it("stores the answer to the pending request and completes it", async () => {
    const { store, db } = config({ request_id: "r1", status: "pending" });
    expect(await storeDirBrowseReport(db, report("r1"))).toEqual({ stored: true });
    expect(store.DIR_BROWSE_REQUEST.status).toBe("completed");
    expect(store.DIR_BROWSE_RESULT.request_id).toBe("r1");
  });

  it("an answer to an older request leaves the newer request and result alone", async () => {
    const { store, db } = config({ request_id: "r2", status: "pending" });
    expect(await storeDirBrowseReport(db, report("r1"))).toEqual({ stored: false });
    expect(store.DIR_BROWSE_REQUEST).toEqual({ request_id: "r2", status: "pending" });
    expect(store.DIR_BROWSE_RESULT).toEqual({ request_id: "before" });
  });

  it("a second answer to a completed request is dropped", async () => {
    const { store, db } = config({ request_id: "r1", status: "completed" });
    expect(await storeDirBrowseReport(db, report("r1"))).toEqual({ stored: false });
    expect(store.DIR_BROWSE_RESULT).toEqual({ request_id: "before" });
  });
});
