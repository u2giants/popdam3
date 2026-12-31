import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../http.ts", () => ({ json: (b: unknown) => b, err: (m: string) => ({ error: m }) }));
vi.mock("../service-client.ts", () => ({ serviceClient: () => ({}) }));
vi.mock("../sku-parser.ts", () => ({ parseSku: async () => null, divisionName: (code: string) => (code === "SP001" ? "Spruce Lic" : code) }));
vi.mock("../metadata-derivation.ts", () => ({ deriveMetadataFromPath: async () => ({}) }));
vi.mock("../licensing-resolution.ts", () => ({ loadAuthoritativeLicensingMaps: async () => ({}), resolveAuthoritativeLicensing: async () => ({}) }));
import { followColdLion, followColdLionSql } from "./metadata-handlers.ts";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const file = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  sku: "ABC12DYMM01",
  division_code: "CW001",
  licensor_id: "disney",
  property_id: "mickey",
  cl_division: "SP001",
  ...over,
});
const coldLion = {
  is_licensed: true,
  licensor_id: "disney",
  licensor_code: "DY",
  licensor_name: "D",
  property_id: "minnie",
  property_code: "ME",
  property_name: "M",
};

const withList = { data: { value: { on: true, leave_alone: { LEFT12ALONE: { division: "reason", licensing: "reason" } } } }, error: null };
let setting: unknown = withList;
beforeEach(() => {
  setting = withList;
});

function run(files: unknown[], answer: unknown = coldLion, checked = files.length, writeError: { message: string } | null = null, groups: unknown[] = []) {
  const writes: Array<{ table: string; updates: Record<string, unknown>; ids: string[]; guards: unknown[] }> = [];
  const db = {
    rpc: async (_: string, { query_text }: { query_text: string }) => ({
      data: [query_text.includes("public.style_groups g") ? { checked: groups.length, last_id: null, files: groups } : { checked, last_id: id(9), files }],
      error: null,
    }),
    from: (table: string) =>
      table === "admin_config" ? { select: () => ({ eq: () => ({ maybeSingle: async () => setting }) }) } : ({
        update: (updates: Record<string, unknown>) => {
          const write = { table, updates, ids: [] as string[], guards: [] as unknown[] };
          const chain = {
            in: (_: string, ids: string[]) => (write.ids = ids, chain),
            eq: (c: string, v: unknown) => (write.guards.push([c, v]), chain),
            is: (c: string, v: unknown) => (write.guards.push([c, v]), chain),
            select: async () => (writes.push(write), { data: write.ids.map((i) => ({ id: i })), error: writeError }),
          };
          return chain;
        },
      }),
  };
  const deps = { loadMaps: vi.fn(async () => ({})), resolve: vi.fn(async () => answer) };
  return { writes, deps, result: followColdLion({}, db as never, deps as never) };
}

describe("files follow ColdLion", () => {
  it("corrects division, licensor and property, once for all files alike", async () => {
    const { writes, result } = run([file(1), file(2)]);
    expect(await result).toMatchObject({ ok: true, done: true, updated: 2, nextOffset: null });
    expect(writes).toHaveLength(1);
    expect(writes[0].ids).toEqual([id(1), id(2)]);
    expect(writes[0].updates).toMatchObject({ division_code: "SP001", division_name: "Spruce Lic", property_id: "minnie", property_name: "M" });
    expect(writes[0].guards).toEqual([["sku", "ABC12DYMM01"], ["division_code", "CW001"], ["licensor_id", "disney"], ["property_id", "mickey"]]);
  });

  it("writes only the division when ColdLion has no complete licensing answer", async () => {
    for (const answer of [{ ...coldLion, property_id: null }, { ...coldLion, is_licensed: false, licensor_id: null, property_id: null }]) {
      const { writes, result } = run([file(1)], answer);
      await result;
      expect(writes[0].updates).toEqual({ division_code: "SP001", division_name: "Spruce Lic" });
    }
  });

  it("keeps the licensing when the latest submissions name another Property", async () => {
    const { writes, result } = run([file(1, { submission_differs: true })]);
    await result;
    expect(writes[0].updates).toEqual({ division_code: "SP001", division_name: "Spruce Lic" });
  });

  it("writes nothing when the resolved answer is what the file has", async () => {
    const { writes, result } = run([file(1, { division_code: "SP001" })], { ...coldLion, property_id: "mickey" });
    expect(await result).toMatchObject({ updated: 0 });
    expect(writes).toHaveLength(0);
  });

  it("continues after a full page, and does not load the catalog for a page without differences", async () => {
    const { deps, result } = run([], coldLion, 500);
    expect(await result).toMatchObject({ done: false, nextOffset: id(9), updated: 0 });
    expect(deps.loadMaps).not.toHaveBeenCalled();
  });

  it("fails the page on a write error, so it is retried", async () => {
    await expect(run([file(1)], coldLion, 1, { message: "timeout" }).result).rejects.toThrow("timeout");
  });

  it("leaves the items on the list alone, and refuses to run without a list", async () => {
    const { writes, result } = run([file(1, { sku: "LEFT12ALONE" }), file(2)]);
    expect(await result).toMatchObject({ updated: 1 });
    expect(writes.map((write) => write.ids)).toEqual([[id(2)]]);
    setting = { data: null, error: null };
    await expect(run([file(1)]).result).rejects.toThrow("leave_alone");
  });

  it("honors a plain reason for both files and groups", async () => {
    setting = { data: { value: { on: true, leave_alone: { ABC12DYMM01: "hold" } } }, error: null };
    const { writes, result } = run([file(1)], coldLion, 1, null, [file(2)]);
    expect(await result).toMatchObject({ updated: 0 });
    expect(writes).toHaveLength(0);
  });

  it("corrects only licensing on unnumbered files still in the same group", async () => {
    const { writes, result } = run([
      file(1, { file_sku: null, fallback_group_id: id(5) }),
      file(2, { file_sku: "", fallback_group_id: id(5) }),
      file(3),
    ]);
    expect(await result).toMatchObject({ updated: 3 });
    for (const [index, sku] of [null, ""].entries()) {
      expect(writes[index].guards.slice(0, 2)).toEqual([["style_group_id", id(5)], ["sku", sku]]);
      expect(writes[index].updates).toMatchObject({ property_id: "minnie" });
      expect(writes[index].updates).not.toHaveProperty("division_code");
    }
    expect(writes[2].updates).toHaveProperty("division_code");
  });

  it("corrects a group that no file of its own decides, after the last page and without its division", async () => {
    const groups = [file(5, { division_code: null }), file(6, { sku: "LEFT12ALONE" })];
    const { writes, result } = run([], coldLion, 3, null, groups);
    expect(await result).toMatchObject({ done: true, updated: 1 });
    expect(writes).toMatchObject([{ table: "style_groups", ids: [id(5)], updates: { property_id: "minnie", is_licensed: true } }]);
    expect(writes[0].updates).not.toHaveProperty("division_code");
    const full = run([], coldLion, 500, null, groups);
    await full.result;
    expect(full.writes).toHaveLength(0);
  });

  it("follows licensing but not the division until the setting is on", async () => {
    setting = { data: { value: { on: false, leave_alone: {} } }, error: null };
    const { writes, result } = run([file(1)]);
    await result;
    expect(writes[0].updates).toMatchObject({ property_id: "minnie" });
    expect(writes[0].updates).not.toHaveProperty("division_code");
    expect(followColdLionSql(null)).not.toContain("p.division_code IS DISTINCT");
    expect(followColdLionSql(null, "assets", true)).toContain("p.division_code IS DISTINCT");
  });

  it("writes new licensing ten files at a time, and a division alone in one go", async () => {
    const many = Array.from({ length: 25 }, (_, n) => file(1, { id: id(1).slice(0, -2) + String(n + 10) }));
    const licensing = run(many);
    expect(await licensing.result).toMatchObject({ updated: 25 });
    expect(licensing.writes.map((write) => write.ids.length)).toEqual([10, 10, 5]);
    const division = run(many, { ...coldLion, property_id: null });
    await division.result;
    expect(division.writes.map((write) => write.ids.length)).toEqual([25]);
  });

  it("holds only the listed part of an item", async () => {
    setting = { data: { value: { on: true, leave_alone: { [file(1).sku as string]: { division: "reason" } } } }, error: null };
    const byDivision = run([file(1)]);
    await byDivision.result;
    expect(byDivision.writes[0].updates).toMatchObject({ property_id: "minnie" });
    expect(byDivision.writes[0].updates).not.toHaveProperty("division_code");
    setting = { data: { value: { on: true, leave_alone: { [file(1).sku as string]: { licensing: "reason" } } } }, error: null };
    const byLicensing = run([file(1)]);
    await byLicensing.result;
    expect(byLicensing.writes[0].updates).toHaveProperty("division_code");
    expect(byLicensing.writes[0].updates).not.toHaveProperty("property_id");
  });

  it.each(["assets", "style_groups"] as const)("leaves out ColdLion items that are not current, for %s", (table) => {
    // Before the one-row test: a current and a not-current row give the current answer, and a
    // not-current row alone gives none, so nothing is written.
    expect(followColdLionSql(null, table)).toMatch(/AND i\.is_current IS NOT FALSE\s+GROUP BY i\.style_number HAVING count\(\*\) = 1/);
  });

  it("refuses a cursor that is not a file id", () => {
    expect(() => followColdLionSql("x' OR true --")).toThrow("UUID");
    expect(followColdLionSql(id(1))).toContain(`id > '${id(1)}'`);
  });
});
