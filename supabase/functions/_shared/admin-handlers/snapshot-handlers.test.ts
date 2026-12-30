import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { requiredAuth } from "../admin-action-access.ts";
import { getResult, reportResult, requestSnapshotRestore, RESTORE_REQUEST_KEY, RESTORE_RESULT_KEY, snapshotCommands } from "../snapshot-requests.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SNAP = "GMT-04-2026.05.29-18.15.01";

function fakeDb() {
  const assets: Record<string, { id: string; relative_path: string; filename: string }> = {
    [A]: { id: A, relative_path: "Decor/Cust Adopted/Ross/a.psd", filename: "a.psd" },
    [B]: { id: B, relative_path: "Decor/Other/b.psd", filename: "b.psd" },
  };
  const cands: Record<string, string[]> = {
    [A]: ["Decor/Cust Adopted/Ross/a.psd", "Decor/Customer Adopted/Ross/a.psd"],
    [B]: ["Decor/Other/b.psd"],
  };
  const config = new Map<string, Record<string, unknown>>();
  const db = {
    config,
    from: (table: string) => ({
      select: () => ({
        eq: (_c: string, v: string) => ({
          maybeSingle: async () => table === "assets" ? { data: assets[v] ?? null } : { data: config.has(v) ? { value: config.get(v) } : null },
        }),
      }),
      upsert: async (row: { key: string; value: Record<string, unknown> }) => {
        config.set(row.key, row.value);
        return { error: null };
      },
    }),
    rpc: async (_fn: string, args: { p_asset_id: string }) => ({ data: cands[args.p_asset_id] ?? [], error: null }),
  };
  return db;
}

describe("snapshot restore requests (popdam3#963)", () => {
  it("restore source must be one of the asset's candidate paths", async () => {
    const db = fakeDb();
    const r = await requestSnapshotRestore(db, { asset_id: A, snapshot: SNAP, source_path: "Decor/Other/b.psd" }, "u");
    expect(r.status).toBe(400);
    expect(db.config.has(RESTORE_REQUEST_KEY)).toBe(false);
    const ok = await requestSnapshotRestore(db, { asset_id: A, snapshot: SNAP, source_path: "Decor/Customer Adopted/Ross/a.psd" }, "u");
    expect(ok.status).toBe(200);
  });

  it("rejects snapshot names that are not GMT-stamped", async () => {
    const db = fakeDb();
    for (const snapshot of ["../../etc", `${SNAP}/..`, "", "x".repeat(300)]) {
      const r = await requestSnapshotRestore(db, { asset_id: A, snapshot, source_path: "Decor/Cust Adopted/Ross/a.psd" }, "u");
      expect(r.status).toBe(400);
    }
  });

  it("destination is never taken from the request", async () => {
    const db = fakeDb();
    await requestSnapshotRestore(db, {
      asset_id: A,
      snapshot: SNAP,
      source_path: "Decor/Customer Adopted/Ross/a.psd",
      destination_dir: "../../etc",
      destination: "/tmp",
    }, "u");
    expect(db.config.get(RESTORE_REQUEST_KEY)?.destination_dir).toBe("Decor/Cust Adopted/Ross");
  });

  it("non-admin cannot list or restore", () => {
    const src = readFileSync(new URL("../../admin-api/index.ts", import.meta.url), "utf-8");
    for (const a of ["request-snapshot-versions", "get-snapshot-versions-result", "request-snapshot-restore", "get-snapshot-restore-result"]) {
      expect(src).toContain(`case "${a}"`);
      expect(requiredAuth(a)).toBe("admin");
    }
    expect(src).toContain('requiredAuth(action) === "dam"');
  });

  it("a restore is refused while one is pending, and a report with the wrong request_id is ignored", async () => {
    const db = fakeDb();
    const ask = () => requestSnapshotRestore(db, { asset_id: A, snapshot: SNAP, source_path: "Decor/Cust Adopted/Ross/a.psd" }, "u");
    const { body } = await ask();
    expect(snapshotCommands(Object.fromEntries(db.config))).toMatchObject({ snapshot_versions: null, snapshot_restore: { request_id: body.request_id } });
    expect((await ask()).status).toBe(409);
    const report = (request_id: unknown) => reportResult(db, RESTORE_REQUEST_KEY, RESTORE_RESULT_KEY, { request_id, ok: true });
    expect((await report("foreign")).body.ignored).toBe(true);
    expect(db.config.has(RESTORE_RESULT_KEY)).toBe(false);
    expect((await report(body.request_id)).body.ignored).toBeUndefined();
    expect(snapshotCommands(Object.fromEntries(db.config)).snapshot_restore).toBeNull();
    expect((await getResult(db, RESTORE_RESULT_KEY, { request_id: "other" })).body.result).toBeNull();
    expect((await getResult(db, RESTORE_RESULT_KEY, { request_id: body.request_id })).body.result).toMatchObject({ ok: true });
  });

  it("a restored copy with a suffixed name is ingested as a new asset, not as a move", () => {
    // Move detection requires same quick_hash AND the same exact disk basename
    // (whitespace included); the restore suffix changes the name.
    const src = readFileSync(new URL("../../agent-api/index.ts", import.meta.url), "utf-8");
    const i = src.indexOf("Move detection: same file relocated");
    const block = src.slice(i, i + 4000);
    expect(block).toMatch(/\.eq\("quick_hash", quickHash\)/);
    expect(block).toMatch(/(pick|findPaged)MoveCandidate\(/);
    const bridge = readFileSync(new URL("../../../../apps/bridge-agent/src/handlers/snapshot-tools.ts", import.meta.url), "utf-8");
    expect(bridge).toMatch(/\(restored \$\{day\}/);
  });

  it("agent-api wires snapshot keys, delivery and report routes", () => {
    const src = readFileSync(new URL("../../agent-api/index.ts", import.meta.url), "utf-8");
    expect(src).toContain('"SNAPSHOT_RESTORE_REQUEST"');
    expect(src).toContain('case "report-snapshot-versions"');
    expect(src).toContain('case "report-snapshot-restore"');
    expect(src).toContain("snapshotCommands(configMap, snapshotVersions)");
  });
});
