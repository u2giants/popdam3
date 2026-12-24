import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { labelsFromFilename } from "../../../apps/worker/src/handlers/tag-finish.ts";
import { admitOldSheets, isBeforeScanCutoff, isSheetFilename } from "./old-sheets.ts";

const ROOT = "Decor/Character Licensed/____New Structure";

function groupsDb(skus: string[]) {
  const lookups: string[][] = [];
  return {
    lookups,
    from: () => ({
      select: () => ({
        in: (_column: string, wanted: string[]) => {
          lookups.push(wanted);
          return Promise.resolve({ data: skus.filter((s) => wanted.includes(s)).map((sku) => ({ sku })), error: null });
        },
      }),
    }),
  };
}

describe("old sheets (#2022)", () => {
  it("admits tech packs, licensing sheets and costing sheets of an existing style group", async () => {
    const paths = [
      `${ROOT}/ABC12XYZ01/ABC12XYZ01_TECH PACK.ai`,
      `${ROOT}/ABC12XYZ01/ABC12XYZ01_licensing sheet.pdf`,
      `${ROOT}/ABC12XYZ01/Sheets/ABC12XYZ01_Costing_Sheet.ai`,
    ];
    expect(await admitOldSheets(groupsDb(["ABC12XYZ01"]), paths)).toEqual(paths);
  });

  it("keeps out old artwork, sheets without an existing group, and sheets outside a style folder", async () => {
    expect(
      await admitOldSheets(groupsDb(["ABC12XYZ01"]), [
        `${ROOT}/ABC12XYZ01/ABC12XYZ01_ART FILE.ai`,
        `${ROOT}/ABC12XYZ01/ABC12XYZ01.psd`,
        `${ROOT}/ABC12XYZ01/Tech Pack Mockup.jpg`,
        `${ROOT}/ABC12XYZ01/Licensing Sheet Mockup.JPEG`,
        `${ROOT}/ABC12XYZ01/costume art.ai`,
        `${ROOT}/ABC12XYZ01/tech pack art/ABC12XYZ01_ART.ai`,
        `${ROOT}/NEW99XYZ01/NEW99XYZ01_TECH PACK.ai`,
        `${ROOT}/Loose files/old tech pack.ai`,
      ]),
    ).toEqual([]);
  });

  it("asks the database nothing when no path is a sheet", async () => {
    const db = groupsDb([]);
    await admitOldSheets(db, [`${ROOT}/ABC12XYZ01/ABC12XYZ01_ART.ai`]);
    expect(db.lookups).toEqual([]);
  });

  it("fails closed when the group lookup fails", async () => {
    const db = { from: () => ({ select: () => ({ in: () => Promise.resolve({ data: null, error: { message: "down" } }) }) }) };
    await expect(admitOldSheets(db, [`${ROOT}/ABC12XYZ01/ABC12XYZ01_TECH PACK.ai`])).rejects.toThrow("down");
  });

  it("applies the cutoff only when one is set", () => {
    expect(isBeforeScanCutoff("2019-12-31T23:59:59Z", "2020-01-01")).toBe(true);
    expect(isBeforeScanCutoff("2020-01-01T00:00:00Z", "2020-01-01")).toBe(false);
    expect(isBeforeScanCutoff("2005-01-01T00:00:00Z", null)).toBe(false);
  });

  it("uses the same sheet names as the tagging worker", () => {
    const sheetLabels = ["tech pack", "licensing sheet", "costing sheet"];
    for (
      const name of [
        "a_tech pack.ai",
        "a-TechPack_1.pdf",
        "a_tech_pack.ai",
        "a licensing-sheet.pdf",
        "a_license sheet.ai",
        "costing sheet.ai",
        "a costing.ai",
        "a_ART.ai",
        "biotechpack.ai",
        "mockup.ai",
      ]
    ) {
      expect(isSheetFilename(name), name).toBe(labelsFromFilename(name).some((l) => sheetLabels.includes(l)));
    }
  });

  it("guards ingest itself and never rewrites the group from an old sheet", () => {
    const source = readFileSync(new URL("../agent-api/index.ts", import.meta.url), "utf8");
    const ingest = source.slice(source.indexOf("async function handleIngest("), source.indexOf("async function handleRetireStaleAsset"));
    expect(ingest.indexOf("admitOldSheets(db, [relativePath])")).toBeGreaterThan(-1);
    expect(ingest.indexOf("admitOldSheets(db, [relativePath])")).toBeLessThan(ingest.indexOf("Move detection"));
    expect(ingest.match(/beforeCutoff\);/g)).toHaveLength(3);
    expect(source).toContain("membershipOnly ? { sku } : {");
  });
});
