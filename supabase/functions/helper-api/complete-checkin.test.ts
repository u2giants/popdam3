import { describe, expect, it } from "vitest";
import { type CompleteCheckinDb, makeCompleteCheckin } from "./complete-checkin.ts";

type Row = Record<string, unknown>;

interface Opts {
  checkout: Row;
  verification?: boolean;
  failTables?: string[];
  nowMs?: number;
}

interface WriteRecord {
  table: string;
  patch: Row;
}

function makeDb(opts: Opts) {
  const tables: Record<string, Row> = {
    asset_checkouts: { ...opts.checkout },
    assets: { id: "a1", quick_hash: "old" },
  };
  const fail = new Set(opts.failTables ?? []);
  const writes: WriteRecord[] = [];
  const db: CompleteCheckinDb = {
    from: (table: string) => ({
      select: () => {
        const q = {
          eq: () => q,
          maybeSingle: async () => ({ data: { ...tables[table] }, error: null }),
        };
        return q;
      },
      update: (patch: Row) => ({
        eq: async () => {
          writes.push({ table, patch });
          if (fail.has(table)) return { error: { message: `${table} write failed` } };
          Object.assign(tables[table], patch);
          return { error: null };
        },
      }),
    }),
  };
  return { db, tables, writes };
}

async function run(opts: Opts, body: Row) {
  const { db, tables, writes } = makeDb(opts);
  const handler = makeCompleteCheckin({
    requireDamCaller: async () => ({ userId: "u1" }),
    serviceClient: () => db,
    isCheckinVerificationEnabled: async () => opts.verification ?? false,
    now: () => opts.nowMs ?? 1_700_000_000_000,
  });
  const req = new Request("https://example.invalid/helper-api/checkouts/complete-checkin", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await handler(req);
  const value = await res.json();
  return { status: res.status, value, tables, writes };
}

const body = {
  checkout_id: "c1",
  final_hash: "h-new",
  final_quick_hash: "q-new",
  final_size: 10,
  upload_method: "smb_local",
};
const queued = { id: "c1", asset_id: "a1", status: "checkin_queued", checkin_hash: null };

describe("complete-checkin", () => {
  it("completes and updates the asset when both writes succeed", async () => {
    const { status, value, tables } = await run({ checkout: queued }, body);
    expect(status).toBe(200);
    expect(value).toMatchObject({ ok: true, status: "complete" });
    expect(tables.asset_checkouts.status).toBe("complete");
    expect(tables.asset_checkouts.verify_deadline_at).toBeNull();
    expect(tables.asset_checkouts.verify_resolve_at).toBeNull();
    expect(tables.asset_checkouts.expected_quick_hash).toBeNull();
    expect(tables.assets.quick_hash).toBe("q-new");
  });

  it("fails retryably and keeps the lock when the asset write fails", async () => {
    const { status, value, tables } = await run({ checkout: queued, failTables: ["assets"] }, body);
    expect(status).toBe(500);
    expect(value.ok).toBe(false);
    expect(tables.asset_checkouts.status).toBe("checkin_queued");
  });

  it("fails when the checkout write fails", async () => {
    const { status } = await run({ checkout: queued, failTables: ["asset_checkouts"] }, body);
    expect(status).toBe(500);
  });

  it("fails when the verification-route write fails", async () => {
    const { status, tables } = await run(
      { checkout: queued, verification: true, failTables: ["asset_checkouts"] },
      { ...body, source_provider: "seafile" },
    );
    expect(status).toBe(500);
    expect(tables.asset_checkouts.status).toBe("checkin_queued");
  });

  it("retry after an ambiguous response succeeds idempotently", async () => {
    const done = { ...queued, status: "complete", checkin_hash: "h-new" };
    const { status, value, writes } = await run({ checkout: done }, body);
    expect(status).toBe(200);
    expect(value).toMatchObject({ ok: true, status: "complete" });
    expect(writes).toHaveLength(0);

    const ver = { ...queued, status: "verifying", checkin_hash: "h-new" };
    const r2 = await run({ checkout: ver, verification: true }, { ...body, source_provider: "seafile" });
    expect(r2.status).toBe(200);
    expect(r2.value).toMatchObject({ ok: true, status: "verifying" });
    expect(r2.writes).toHaveLength(0);
  });

  it("rejects completing a different upload on a finished checkout", async () => {
    const done = { ...queued, status: "complete", checkin_hash: "h-other" };
    const { status, writes } = await run({ checkout: done }, body);
    expect(status).toBe(409);
    expect(writes).toHaveLength(0);
  });

  it("retry of a complete row succeeds after verification is turned on, with no writes", async () => {
    const done = { ...queued, status: "complete", checkin_hash: "h-new" };
    const { status, value, tables, writes } = await run(
      { checkout: done, verification: true, failTables: ["assets", "asset_checkouts"] },
      { ...body, source_provider: "seafile" },
    );
    expect(status).toBe(200);
    expect(value).toMatchObject({ ok: true, checkout_id: "c1", status: "complete" });
    expect(writes).toHaveLength(0);
    expect(tables.asset_checkouts.status).toBe("complete");
  });

  it("retry of a verifying row returns verifying after verification is turned off, with no writes", async () => {
    const ver = {
      ...queued,
      status: "verifying",
      checkin_hash: "h-new",
      verify_deadline_at: "2026-12-01T00:30:00.000Z",
      verify_resolve_at: "2026-12-01T02:00:00.000Z",
      expected_quick_hash: "q-new",
    };
    const { status, value, tables, writes } = await run(
      { checkout: ver, verification: false, failTables: ["assets", "asset_checkouts"] },
      { ...body, source_provider: "seafile" },
    );
    expect(status).toBe(200);
    expect(value).toMatchObject({ ok: true, checkout_id: "c1", status: "verifying" });
    expect(writes).toHaveLength(0);
    expect(tables.asset_checkouts.status).toBe("verifying");
  });

  it("new upload over a verifying row with verification off completes and clears verify fields", async () => {
    const ver = {
      ...queued,
      status: "verifying",
      checkin_hash: "h-old",
      verify_deadline_at: "2026-12-01T00:30:00.000Z",
      verify_resolve_at: "2026-12-01T02:00:00.000Z",
      expected_quick_hash: "q-old",
    };
    const { status, value, tables } = await run(
      { checkout: ver, verification: false },
      { ...body, source_provider: "seafile" },
    );
    expect(status).toBe(200);
    expect(value).toMatchObject({ ok: true, checkout_id: "c1", status: "complete" });
    expect(tables.assets.quick_hash).toBe("q-new");
    expect(tables.asset_checkouts.status).toBe("complete");
    expect(tables.asset_checkouts.checkin_hash).toBe("h-new");
    expect(tables.asset_checkouts.verify_deadline_at).toBeNull();
    expect(tables.asset_checkouts.verify_resolve_at).toBeNull();
    expect(tables.asset_checkouts.expected_quick_hash).toBeNull();
  });

  it("same hash against an active row is still 409", async () => {
    const active = { ...queued, status: "active", checkin_hash: "h-new" };
    const { status, value, writes } = await run({ checkout: active }, body);
    expect(status).toBe(409);
    expect(value.ok).toBe(false);
    expect(writes).toHaveLength(0);
  });

  it("retry of a complete row does not touch assets", async () => {
    const done = { ...queued, status: "complete", checkin_hash: "h-new" };
    const { status, value, tables, writes } = await run(
      { checkout: done, failTables: ["assets"] },
      body,
    );
    expect(status).toBe(200);
    expect(value).toMatchObject({ ok: true, checkout_id: "c1", status: "complete" });
    expect(tables.assets.quick_hash).toBe("old");
    expect(writes).toHaveLength(0);
  });
});
