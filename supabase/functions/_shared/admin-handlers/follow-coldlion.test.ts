import { describe, expect, it } from "vitest";
import { type FollowColdlionDeps, followColdlionLicensing } from "./follow-coldlion.ts";

type Row = Record<string, unknown>;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const setting: Row = { key: "FILES_FOLLOW_COLDLION", value: { leave_alone: { LEFT12ALONE: "reason" } } };

function fakeDb(
  tables: Record<string, Row[]>,
  opts: { failTable?: string; failTimes?: number; failAfter?: number; beforeWrite?: (table: string) => void; submitted?: Row[]; noList?: boolean } = {},
) {
  const writes: { table: string; ids: unknown[] }[] = [];
  const pending = new Map<string, string>();
  let successesLeft = opts.failAfter ?? 0;
  let failuresLeft = opts.failTimes ?? Infinity;
  const from = (table: string) => {
    if (table === "admin_config") {
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: opts.noList ? null : setting, error: null }) }),
          in: (_: string, keys: string[]) => ({
            data: keys.filter((key) => pending.has(key)).map((key) => ({ key, value: { target: pending.get(key) } })),
            error: null,
          }),
        }),
        upsert: ({ key, value }: { key: string; value: { target: string } }) => {
          pending.set(key, value.target);
          return { error: null };
        },
        delete: () => ({
          eq: (_: string, key: string) => ({
            eq: (_: string, value: string) => {
              if (pending.get(key) === value) pending.delete(key);
              return { error: null };
            },
          }),
        }),
      };
    }
    const filters: ((r: Row) => boolean)[] = [];
    let values: Row | null = null;
    let limit = Infinity;
    const where = (f: (r: Row) => boolean) => (filters.push(f), chain);
    const chain: Record<string, unknown> = {
      select: () => chain,
      update: (v: Row) => (values = v, chain),
      eq: (c: string, v: unknown) => where((r) => r[c] === v),
      is: (c: string, v: unknown) => where((r) => r[c] === v),
      not: (c: string, _: string, v: unknown) => where((r) => r[c] !== v),
      gt: (c: string, v: string) => where((r) => String(r[c]) > v),
      in: (c: string, v: unknown[]) => where((r) => v.includes(r[c])),
      order: () => chain,
      limit: (n: number) => (limit = n, chain),
      then: (resolve: (v: unknown) => void) => {
        if (values && opts.failTable === table && successesLeft-- <= 0 && failuresLeft-- > 0) return resolve({ data: null, error: { message: "boom" } });
        if (values) opts.beforeWrite?.(table);
        const hit = tables[table].filter((r) => filters.every((f) => f(r))).slice(0, limit);
        if (values) {
          hit.forEach((r) => Object.assign(r, values));
          writes.push({ table, ids: hit.map((r) => r.id) });
        }
        resolve({ data: hit.map((r) => ({ ...r })), error: null });
      },
    };
    return chain;
  };
  return { db: { from, rpc: async () => ({ data: opts.submitted ?? [], error: null }) } as never, writes };
}

const answer = {
  is_licensed: true,
  licensor_id: "NEW-L",
  licensor_code: "L",
  licensor_name: "Lic",
  property_id: "NEW-P",
  property_code: "P",
  property_name: "Prop",
};
const deps = (bySku: Record<string, Row>): FollowColdlionDeps => ({
  loadMaps: (async () => ({})) as never,
  resolve:
    (async (_db: unknown, _l: boolean, item: { sku: string }) => bySku[item.sku] ?? { is_licensed: null, licensor_id: null, property_id: null }) as never,
});
const product = (n: number, sku: string, extra: Row = {}): Row => ({
  id: id(n),
  sku,
  division_code: "SP001",
  is_licensed: true,
  licensor_id: "OLD-L",
  property_id: "OLD-P",
  ...extra,
});
const file = (n: number, extra: Row = {}): Row => ({
  id: id(n),
  style_group_id: id(1),
  is_deleted: false,
  sku: "SKU1",
  licensor_id: "OLD-L",
  property_id: "OLD-P",
  ...extra,
});

describe("followColdlionLicensing", () => {
  it("writes the product first, then only its own files", async () => {
    const tables = {
      style_groups: [product(1, "SKU1")],
      assets: [
        file(11),
        file(12, { licensor_id: null, property_id: null }),
        file(13, { sku: "OTHER" }),
        file(14, { sku: null, licensor_id: null, property_id: null }),
        file(15, { sku: null }),
        file(16, { is_deleted: true }),
        file(17, { licensor_id: "NEW-L", property_id: "NEW-P" }),
      ],
    };
    const { db, writes } = fakeDb(tables);
    expect(await followColdlionLicensing({}, db, deps({ SKU1: answer }))).toMatchObject({ done: true, updated: 1, files_updated: 3 });
    expect(writes).toEqual([{ table: "style_groups", ids: [id(1)] }, { table: "assets", ids: [id(11), id(12)] }, { table: "assets", ids: [id(15)] }]);
    expect(tables.style_groups[0]).toMatchObject({ property_id: "NEW-P", property_name: "Prop" });
    expect(tables.assets[2]).toMatchObject({ licensor_id: "OLD-L" });
  });

  it("leaves a product alone when ColdLion agrees, is silent, says unlicensed or has no property", async () => {
    const { db, writes } = fakeDb({
      style_groups: [
        product(1, "SAME", { licensor_id: "NEW-L", property_id: "NEW-P" }),
        product(2, "GONE"),
        product(3, "GENERIC"),
        product(4, "HALF"),
      ],
      assets: [file(11)],
    });
    const out = await followColdlionLicensing(
      {},
      db,
      deps({ SAME: answer, GENERIC: { is_licensed: false, licensor_id: null, property_id: null }, HALF: { ...answer, property_id: null } }),
    );
    expect(out).toMatchObject({ updated: 0, total: 4 });
    expect(writes).toEqual([]);
  });

  it("leaves listed products alone, and refuses to run without the list", async () => {
    const tables = { style_groups: [product(1, "LEFT12ALONE"), product(2, "SKU1")], assets: [] };
    const { db, writes } = fakeDb(tables);
    expect(await followColdlionLicensing({}, db, deps({ LEFT12ALONE: answer, SKU1: answer }))).toMatchObject({ updated: 1 });
    expect(writes).toEqual([{ table: "style_groups", ids: [id(2)] }]);
    await expect(followColdlionLicensing({}, fakeDb(tables, { noList: true }).db, deps({ SKU1: answer }))).rejects.toThrow("leave_alone");
  });

  it("holds a product whose newest submissions name another Property than ColdLion", async () => {
    for (const [name, updated] of [["other", 0], ["prop", 1]] as const) {
      const { db } = fakeDb({ style_groups: [product(1, "SKU1")], assets: [] }, {
        submitted: [{ style_code: "SKU1", licensor_id: "NEW-L", property_name: name }],
      });
      expect(await followColdlionLicensing({}, db, deps({ SKU1: answer }))).toMatchObject({ updated });
    }
  });

  it("fills a product that has no licensing yet", async () => {
    const { db } = fakeDb({ style_groups: [product(1, "SKU1", { is_licensed: false, licensor_id: null, property_id: null })], assets: [] });
    expect(await followColdlionLicensing({}, db, deps({ SKU1: answer }))).toMatchObject({ updated: 1 });
  });

  it("loses to a concurrent change and does not touch the files", async () => {
    const tables = { style_groups: [product(1, "SKU1")], assets: [file(11)] };
    const { db } = fakeDb(tables, {
      beforeWrite: () => {
        tables.style_groups[0].property_id = "SOMEONE";
      },
    });
    expect(await followColdlionLicensing({}, db, deps({ SKU1: answer }))).toMatchObject({ updated: 0 });
    expect(tables.assets[0].property_id).toBe("OLD-P");
  });

  it("pages by id and writes files in chunks", async () => {
    const style_groups = Array.from({ length: 101 }, (_, i) => product(i + 1, `SKU${i + 1}`));
    const assets = Array.from({ length: 45 }, (_, i) => file(1000 + i));
    const { db, writes } = fakeDb({ style_groups, assets });
    const first = await followColdlionLicensing({}, db, deps({ SKU1: answer, SKU101: answer }));
    expect(first).toMatchObject({ done: false, nextOffset: id(100), updated: 1, files_updated: 45 });
    expect(writes.filter((w) => w.table === "assets").map((w) => w.ids.length)).toEqual([10, 10, 10, 10, 5]);
    expect(await followColdlionLicensing({ after_id: id(100) }, db, deps({ SKU101: answer }))).toMatchObject({ done: true, updated: 1 });
  });

  it("tries a failed file write once more, so the files are not left behind", async () => {
    const tables = { style_groups: [product(1, "SKU1")], assets: [file(11)] };
    const { db } = fakeDb(tables, { failTable: "assets", failTimes: 1 });
    expect(await followColdlionLicensing({}, db, deps({ SKU1: answer }))).toMatchObject({ updated: 1, files_updated: 1 });
    expect(tables.assets[0].property_id).toBe("NEW-P");
  });

  it("resumes after both attempts at the second batch fail, even when the product still matches", async () => {
    const assets = Array.from({ length: 12 }, (_, i) => file(100 + i));
    const tables = { style_groups: [product(1, "SKU1")], assets };
    const { db, writes } = fakeDb(tables, { failTable: "assets", failAfter: 1, failTimes: 2 });
    const run = () => followColdlionLicensing({}, db, deps({ SKU1: answer }));
    await expect(run()).rejects.toThrow(/SKU1: boom/);
    expect(tables.style_groups[0].property_id).toBe("NEW-P");
    expect(assets.filter((row) => row.property_id === "NEW-P")).toHaveLength(10);
    await expect(run()).resolves.toMatchObject({ updated: 0, files_updated: 2 });
    expect(writes.at(-1)?.ids).toEqual([id(110), id(111)]);
    assets[0].property_id = "LATER";
    await expect(run()).resolves.toMatchObject({ updated: 0, files_updated: 0 });
    expect(assets[0].property_id).toBe("LATER");
  });

  it("rechecks ownership and counts only files still eligible at write time", async () => {
    const assets = [file(11), file(12), file(13), file(14)];
    const { db } = fakeDb({ style_groups: [product(1, "SKU1")], assets }, {
      beforeWrite: (table) => {
        if (table !== "assets") return;
        assets[0].style_group_id = id(2);
        assets[1].sku = "OTHER";
        assets[2].is_deleted = true;
      },
    });
    expect(await followColdlionLicensing({}, db, deps({ SKU1: answer }))).toMatchObject({ files_updated: 1 });
    expect(assets.map((row) => row.property_id)).toEqual(["OLD-P", "OLD-P", "OLD-P", "NEW-P"]);
  });

  it("reports a failed write and refuses a bad cursor", async () => {
    const { db } = fakeDb({ style_groups: [product(1, "SKU1")], assets: [file(11)] }, { failTable: "assets" });
    await expect(followColdlionLicensing({}, db, deps({ SKU1: answer }))).rejects.toThrow(/SKU1: boom/);
    await expect(followColdlionLicensing({ after_id: "x" }, db, deps({}))).rejects.toThrow(/UUID/);
  });
});
