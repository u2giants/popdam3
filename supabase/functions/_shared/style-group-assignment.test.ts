import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { assignStyleGroup, isStrayFile, itemDetailFields, keepKnownDivision, unassignStyleGroup } from "./style-group-assignment.ts";

function fixtureDb(result: { data: Array<{ id: string }> | null; error: { message: string } | null }) {
  const select = vi.fn().mockResolvedValue(result);
  const assignment = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    select,
    then: (resolve: (value: typeof result) => void) => Promise.resolve(result).then(resolve),
  };
  const from = vi.fn().mockReturnValue(assignment);
  return { db: { from }, assignment, from };
}

const base = { assetId: "asset-1", sku: "sku-1", groupFields: { sku: "sku-1" }, existingGroup: { id: "group-1", sku: "sku-1" }, currentStyleGroupId: null };

describe("item details a file supplies to its group (#2512)", () => {
  it("supplies nothing when the file name has no item number", () => {
    expect(itemDetailFields({ licensor_id: null })).toEqual({});
  });

  it("supplies every detail, blanks included, when it has one", () => {
    const fields = itemDetailFields({ sku: "ABC12DYMM01", division_code: "SP001", division_name: "Spruce Lic", mg01_code: "A" });
    expect(Object.keys(fields)).toHaveLength(10);
    expect(fields).toMatchObject({ division_code: "SP001", division_name: "Spruce Lic", mg01_code: "A", size_code: null });
    expect(fields).not.toHaveProperty("sku");
  });

  it("is what file intake uses", () => {
    const source = readFileSync(new URL("../agent-api/index.ts", import.meta.url), "utf8");
    expect(source).toContain("...itemDetailFields(skuFields)");
    expect(source).not.toMatch(/division_code: skuFields\.division_code/);
  });
});

describe("opt-in style-group assignment measurement", () => {
  it("returns the exact affected row count only when requested", async () => {
    const { db, assignment } = fixtureDb({ data: [{ id: "asset-1" }], error: null });
    const observed = vi.fn();
    await assignStyleGroup(db, { ...base, onAssetUpdate: observed });
    expect(observed).toHaveBeenCalledWith(1, 1);
    expect(assignment.select).toHaveBeenCalledWith("id");
  });

  it("does not add a returning read when disabled or membership is unchanged", async () => {
    const { db, assignment } = fixtureDb({ data: [{ id: "asset-1" }], error: null });
    await assignStyleGroup(db, base);
    expect(assignment.select).not.toHaveBeenCalled();
    const observed = vi.fn();
    await assignStyleGroup(db, { ...base, currentStyleGroupId: "group-1", onAssetUpdate: observed });
    expect(observed).not.toHaveBeenCalled();
  });

  it("records zero success and preserves the existing failure", async () => {
    const { db } = fixtureDb({ data: null, error: { message: "failed" } });
    const observed = vi.fn();
    await expect(assignStyleGroup(db, { ...base, onAssetUpdate: observed }))
      .rejects.toThrow("asset style group assignment failed");
    expect(observed).toHaveBeenCalledWith(1, 0);
  });
});

describe("a file named for another style (#680)", () => {
  const licensorChange = { ...base, groupFields: { sku: "sku-1", licensor_id: "other" }, existingGroup: { id: "group-1", sku: "sku-1", licensor_id: "own" } };

  it("joins the group without rewriting its licensor", async () => {
    const { db, assignment } = fixtureDb({ data: [{ id: "asset-1" }], error: null });
    const result = await assignStyleGroup(db, { ...licensorChange, strayFile: true });
    expect(result.metadataUpdated).toBe(false);
    expect(assignment.update).toHaveBeenCalledTimes(1);
    expect(assignment.update).toHaveBeenCalledWith({ style_group_id: "group-1" });
  });

  it("still lets the style's own file update the group", async () => {
    const single = vi.fn().mockResolvedValue({ data: { id: "group-1" }, error: null });
    const update = vi.fn().mockReturnValue({ eq: () => ({ select: () => ({ single }) }) });
    const result = await assignStyleGroup({ from: () => ({ update }) }, { ...licensorChange, currentStyleGroupId: "group-1" });
    expect(result.metadataUpdated).toBe(true);
    expect(update).toHaveBeenCalledWith({ licensor_id: "other" });
  });

  it("tells another style from a longer, shorter or differently cased form of the same one", () => {
    expect(isStrayFile("ZZ00BBBB02", "ZZ00AAAA01")).toBe(true);
    for (const own of ["ZZ00AAAA01", "zz00aaaa01", "ZZ00AAAA01WB", "ZZ00AAAA", undefined, ""]) expect(isStrayFile(own, "ZZ00AAAA01")).toBe(false);
  });
});

function fixtureClearDb(result: { error: { message: string } | null }) {
  const chain = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    then: (resolve: (value: typeof result) => void) => Promise.resolve(result).then(resolve),
  };
  const from = vi.fn().mockReturnValue(chain);
  return { db: { from }, chain, from };
}

describe("stale style-group clearing (issue #990)", () => {
  it("clears in one guarded update that skips already-ungrouped assets", async () => {
    const { db, chain } = fixtureClearDb({ error: null });
    await unassignStyleGroup(db, "asset-1");
    expect(chain.update).toHaveBeenCalledWith({ style_group_id: null });
    expect(chain.eq).toHaveBeenCalledWith("id", "asset-1");
    expect(chain.not).toHaveBeenCalledWith("style_group_id", "is", null);
  });

  it("propagates a failed clear instead of leaving drift silent", async () => {
    const { db } = fixtureClearDb({ error: { message: "failed" } });
    await expect(unassignStyleGroup(db, "asset-1"))
      .rejects.toThrow("asset style group clear failed");
  });

  it("is wired into every path change in agent-api", () => {
    const source = readFileSync(new URL("../agent-api/index.ts", import.meta.url), "utf8");
    const assign = source.slice(
      source.indexOf("async function assignToStyleGroup("),
      source.indexOf("// ── Route: ingest"),
    );
    // No-SKU path + a held group → clear; an already-ungrouped asset is not rewritten.
    expect(assign).toMatch(/if \(!sku\) \{[\s\S]*if \(existing\?\.styleGroupId\) await unassignStyleGroup\(db, assetId\);/);

    // Move detection during ingestion passes the held group id so the clear is conditional.
    expect(source).toMatch(
      /assignToStyleGroup\(relativePath, existingByHash\.id, skuFields, reDerived, licensing, db, \{\s*styleGroupId: \(existingByHash\.style_group_id as string \| null\) \?\? null/,
    );
  });
});

describe("an item that ColdLion does not have (popcre/shared-db#8411)", () => {
  const unknown = () => ({ sku: "ABC12DYMM01", division_code: null, division_name: null, mg01_code: "A" });

  it("does not blank its group's division", () => {
    const fields = itemDetailFields(unknown());
    expect(fields).not.toHaveProperty("division_code");
    expect(fields).not.toHaveProperty("division_name");
    expect(fields).toMatchObject({ mg01_code: "A", size_code: null });
  });

  it("keeps the division a file already has, but not that of another item", () => {
    const same = unknown();
    keepKnownDivision(same, { sku: "ABC12DYMM01", division_code: "SP001" });
    expect(same).not.toHaveProperty("division_code");
    const renamed = unknown();
    keepKnownDivision(renamed, { sku: "XYZ34DYMM01", division_code: "SP001" });
    expect(renamed.division_code).toBeNull();
    const added = unknown();
    keepKnownDivision(added, null);
    expect(added.division_code).toBeNull();
  });
});
