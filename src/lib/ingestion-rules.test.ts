import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EXCLUDED_FOLDERS, explainIngestion, IngestionRule, matchesImageRules, normalizeIngestionRules, takesAnyPdfInFolder, validateIngestionRuleValue,
} from "./ingestion-rules";

const rule = (kind: IngestionRule["kind"], value: string, enabled = true): IngestionRule => ({ id: value, kind, value, enabled });

describe("ingestion rules", () => {
  it("keeps the edge copy identical to the agent copy", () => {
    expect(readFileSync("supabase/functions/_shared/ingestion-rules.ts", "utf8").replace(/\r\n/g, "\n"))
      .toBe(readFileSync("packages/agent-common/src/ingestion-rules.ts", "utf8").replace(/\r\n/g, "\n"));
  });

  it("keeps the displayed folder list identical to the path filter", () => {
    const src = readFileSync("packages/path-filters/index.ts", "utf8").replace(/\r\n/g, "\n");
    const block = src.match(/const BLOCKLIST = new Set\(\[([\s\S]*?)\]\)/)![1];
    expect([...block.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...EXCLUDED_FOLDERS]);
  });

  it("applies the built-in rules", () => {
    expect(explainIngestion("Decor/a/art.psd", []).ingested).toBe(true);
    expect(explainIngestion("Decor/a/art.AI", []).ingested).toBe(true);
    expect(explainIngestion("Decor/a/notes.txt", []).ingested).toBe(false);
    expect(explainIngestion("Decor/a/invoice.pdf", []).ingested).toBe(false);
    expect(explainIngestion("Decor/a/Tech Pack v2.pdf", []).ingested).toBe(true);
    expect(explainIngestion("Decor/a/photo.jpg", []).ingested).toBe(false);
    expect(explainIngestion("Decor/a/x_compview.png", []).ingested).toBe(true);
    expect(explainIngestion("Decor/_old/art.psd", []).ingested).toBe(false);
    expect(explainIngestion("Decor/@eaDir/art.psd", []).ingested).toBe(false);
  });

  it("shows the server rejection of ___old folders without excluding __old", () => {
    expect(explainIngestion("Decor/___OLD/art.psd", [])).toEqual({
      ingested: false,
      reason: 'The server rejects files in folder "___OLD".',
    });
    expect(explainIngestion("Decor/__old/art.psd", []).ingested).toBe(true);
  });

  it("includes mockup raster filenames without admitting unrelated images", () => {
    for (const extension of ["png", "jpg", "jpeg", "PNG", "JPG", "JPEG"]) {
      expect(explainIngestion(`Decor/a/Product_MoCkUp.${extension}`, []).ingested).toBe(true);
      expect(explainIngestion(`Decor/mockup/photo.${extension}`, []).ingested).toBe(false);
      expect(explainIngestion(`Decor/_old/mockup.${extension}`, []).ingested).toBe(false);
      expect(explainIngestion(`Decor/a/draft_mockup.${extension}`, [rule("filename_exclude", "draft")]).ingested).toBe(false);
    }
  });

  it("applies added rules only while enabled", () => {
    expect(explainIngestion("a/spec sheet.pdf", [rule("pdf_include", "spec sheet")]).ingested).toBe(true);
    expect(explainIngestion("a/spec sheet.pdf", [rule("pdf_include", "spec sheet", false)]).ingested).toBe(false);
    expect(explainIngestion("a/photo.jpg", [rule("image_include", "photo")]).ingested).toBe(true);
    expect(explainIngestion("a/draft-art.psd", [rule("filename_exclude", "draft")]).ingested).toBe(false);
    expect(explainIngestion("Temp/art.psd", [rule("folder_exclude", "temp")]).ingested).toBe(false);
    expect(explainIngestion("Temporary/art.psd", [rule("folder_exclude", "temp")]).ingested).toBe(true);
  });

  it("takes any PDF in a New Structure style folder that has no art file", () => {
    const folder = ["Decor", "Character Licensed", "____New Structure", "In Development", "SQX26DYMM03"];
    expect(takesAnyPdfInFolder(folder, ["SQX26DYMM03 DE METAL SIGN.pdf", "SQX26DYMM03.jpg", "Thumbs.db"])).toBe(true);
    expect(takesAnyPdfInFolder(folder, ["a.pdf", "art.PSD"])).toBe(false);
    expect(takesAnyPdfInFolder(folder, ["a.pdf", "art.ai"])).toBe(false);
    expect(takesAnyPdfInFolder(folder, ["a.pdf", "._art.ai"])).toBe(true);
    expect(takesAnyPdfInFolder([...folder, "PPS Photos"], ["audit.pdf"])).toBe(false);
    expect(takesAnyPdfInFolder(["Decor", "Old", "SQX26DYMM03"], ["a.pdf"])).toBe(false);
    expect(takesAnyPdfInFolder(["Decor", "____New Structure", "WALL ART"], ["a.pdf"])).toBe(false);
    expect(explainIngestion("Decor/____New Structure/SQX26DYMM03/DE METAL SIGN.pdf", []).ingested).toBe(true);
    expect(explainIngestion("Decor/____New Structure/SQX26DYMM03/PPS Photos/audit.pdf", []).ingested).toBe(false);
    expect(explainIngestion("Decor/____New Structure/SQX26DYMM03/draft.pdf", [rule("filename_exclude", "draft")]).ingested).toBe(false);
  });

  it("lets an exclusion beat an inclusion", () => {
    expect(explainIngestion("a/tech pack draft.pdf", [rule("filename_exclude", "draft")]).ingested).toBe(false);
  });

  it("drops damaged rules and refuses over-broad text", () => {
    expect(normalizeIngestionRules("nope")).toEqual([]);
    expect(normalizeIngestionRules([{ id: "1", kind: "bad", value: "abc" }, { id: "2", kind: "pdf_include", value: "a" }, null])).toEqual([]);
    const twice = [{ id: "1", kind: "pdf_include", value: "Spec" }, { id: "2", kind: "pdf_include", value: "spec " }];
    expect(normalizeIngestionRules(twice)).toHaveLength(1);
    expect(validateIngestionRuleValue("pdf_include", "ab")).toBeTruthy();
    expect(validateIngestionRuleValue("folder_exclude", "a/b")).toBeTruthy();
    expect(validateIngestionRuleValue("folder_exclude", "tmp")).toBeNull();
  });
});

it("imports COMP images automatically (owner ruling 2026-11-10)", () => {
  for (const n of ["A_COMP.jpg", "A_COMPVIEW.png", "A-COMP-VIEW.jpeg", "A_COMP_VIEW.jpg", "A comp view.jpg"]) {
    expect(matchesImageRules(n, [])).toBe(true);
  }
  for (const n of ["complete.jpg", "component.png", "A_compare.jpg"]) {
    expect(matchesImageRules(n, [])).toBe(false);
  }
});
