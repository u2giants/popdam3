import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = ["src/pages/styles/columnDefs.tsx", "src/pages/styles/columns.ts", "src/pages/styles/helpers.ts"]
  .map((file) => readFileSync(`${process.cwd()}/${file}`, "utf8"))
  .join("\n");
const importer = readFileSync(`${process.cwd()}/scripts/import-style-tracker-xlsx.py`, "utf8");

describe("Master Data source column contract", () => {
  it("keeps the Generic columns after UPC Code aligned with Google", () => {
    expect(importer).toContain('"U": "upc_code", "V": "sample_received"');
    expect(importer).toContain('"AB": "ordered_proff_photos", "AC": "ordered_test_report", "AD": "professional_photos"');
    expect(page).toContain('{ letter: "AB", header: "Ordered Proff Photos"');
    expect(page).toContain('{ letter: "AD", header: "Professional Photos"');
  });

  it("uses the same Yes/No behavior for Professional Photos in both tabs", () => {
    expect(page.match(/header: "Professional Photos"[^\n]+yesNo: true/g)).toHaveLength(2);
    expect(page).toContain('column.yesNo');
    expect(page).toContain('values: ["Yes", "No"]');
  });

  it("matches Google date and Yes/No types and omits Generic's blank A column", () => {
    expect(page).not.toContain('{ letter: "A", header: "A"');
    expect(page).toContain('{ letter: "V", header: "RFQ Code"');
    expect(page.match(/header: "Test report"[^\n]+yesNo: true/g)).toHaveLength(2);
    expect(page).toContain('header: "Concept Sent", width: 145, typedField: "concept_status", legacyKey: "concept_sent", date: true');
    expect(page).toContain('header: "Sample Received", width: 170, legacyKey: "sample_received", date: true');
    expect(page).toContain('{ letter: "U", header: "UPC Code", width: 150, legacyKey: "upc_code", number: true }');
    expect(importer).toContain('"V": "rfq_code"');
  });

  it("refuses an import when the workbook headers drift again", () => {
    expect(importer).toContain("validate_headers(sheet_name, worksheet)");
    expect(importer).toContain("refusing a shifted import");
  });
});
