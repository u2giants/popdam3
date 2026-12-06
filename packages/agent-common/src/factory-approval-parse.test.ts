import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  detectFactoryApprovalProgram,
  parseFactoryApprovalForm,
  parseFamaForm,
  parseFormDate,
  parseNbcuLmsForm,
  UnsupportedProgramError,
} from "./factory-approval-parse.ts";

const FAMA = `FACILITY AND MERCHANDISE AUTHORIZATION
FAMA ID
1WSJUPOCR6TX
Issuance Date: 12/05/2025
LICENSEE/VENDOR NAME:
POP CREATIONS INC (VEN-000123)
FACILITY NAME:
ZHEJIANG MYART CULTURAL AND CREATIVE PRODUCTS CO., LTD (FAC-046111)
FACILITY ALIAS NAME(S):
Hangzhou Okay Home Products Co., Ltd.
OKAY HOME
FACILITY ADDRESS:
No. 1 Road, Hangzhou, China
`;

const LMS = `NBCUniversal
WAIVER APPROVAL
Manufacturer Name: Zhejiang Xianju Tianyuan Crafts Co Ltd
Manufacturer Code: L-12813
Issued Date: May 28, 2026
Approval Expiration Date: May 28, 2027
`;

test("FAMA fields (reading order)", () => {
  const f = parseFamaForm(FAMA);
  assert.equal(f.name, "ZHEJIANG MYART CULTURAL AND CREATIVE PRODUCTS CO., LTD");
  assert.equal(f.number, "FAC-046111");
  assert.equal(f.formReference, "1WSJUPOCR6TX");
  assert.equal(f.issuedOn, "2025-12-05");
  assert.equal(f.expiresOn, null);
  assert.deepEqual(f.aliases, ["Hangzhou Okay Home Products Co., Ltd.", "OKAY HOME"]);
  assert.equal(detectFactoryApprovalProgram(FAMA), "disney");
});

test("FAMA label and value on one line (layout text)", () => {
  const f = parseFamaForm("FAMA ID: 1WSJUPOCR6TX\nFACILITY NAME: ACME CO (FAC-000001)\nIssuance Date: 01/02/2026\n");
  assert.equal(f.name, "ACME CO");
  assert.equal(f.number, "FAC-000001");
  assert.equal(f.formReference, "1WSJUPOCR6TX");
  assert.equal(f.issuedOn, "2026-01-02");
});

test("NBCU LMS fields", () => {
  const f = parseNbcuLmsForm(LMS);
  assert.equal(f.name, "Zhejiang Xianju Tianyuan Crafts Co Ltd");
  assert.equal(f.number, "L-12813");
  assert.equal(f.issuedOn, "2026-05-28");
  assert.equal(f.expiresOn, "2027-05-28");
  assert.equal(detectFactoryApprovalProgram(LMS), "nbcu");
});

test("dates", () => {
  assert.equal(parseFormDate("28 May 2027"), "2027-05-28");
  assert.equal(parseFormDate("Sept. 3, 2026"), "2026-09-03");
  assert.equal(parseFormDate("2026-02-30"), null);
  assert.equal(parseFormDate("soon"), null);
});

// Real samples: text extracted from the PDFs, when present on this machine.
for (const [file, check] of [
  [process.env.FAMA_SAMPLE_TXT, (t: string) => {
    const f = parseFamaForm(t);
    assert.equal(f.name, "ZHEJIANG MYART CULTURAL AND CREATIVE PRODUCTS CO., LTD");
    assert.equal(f.number, "FAC-046111");
    assert.equal(f.formReference, "1WSJUPOCR6TX");
    assert.equal(f.issuedOn, "2025-12-05");
  }],
  [process.env.LMS_SAMPLE_TXT, (t: string) => {
    const f = parseNbcuLmsForm(t);
    assert.equal(f.name, "Zhejiang Xianju Tianyuan Crafts Co Ltd");
    assert.equal(f.number, "L-12813");
    assert.equal(f.issuedOn, "2026-05-28");
    assert.equal(f.expiresOn, "2027-05-28");
  }],
] as const) {
  test(`real sample ${file ?? "(not set)"}`, { skip: !file || !existsSync(file) }, () => check(readFileSync(file as string, "utf8")));
}

// Issue #1346: fillable-form text with every label first and values later. Values invented.
const FAMA_OUT_OF_ORDER = `FACILITY AND MERCHANDISE AUTHORIZATION
FAMA ID
Issuance Date
LICENSEE/VENDOR NAME:
FACILITY NAME:
FACILITY ALIAS NAME(S):
FACILITY ADDRESS:
EXAMPLE TOYS CO., LTD (FAC-000777)
AB12CD34EF56
03/04/2026
Sample Gifts Products Co., Ltd.
`;

test("FAMA out-of-order labels then values", () => {
  const f = parseFamaForm(FAMA_OUT_OF_ORDER);
  assert.equal(f.name, "EXAMPLE TOYS CO., LTD");
  assert.equal(f.number, "FAC-000777");
  assert.equal(f.formReference, "AB12CD34EF56");
  assert.equal(f.issuedOn, "2026-03-04");
  assert.deepEqual(f.aliases, ["Sample Gifts Products Co., Ltd."]);
});

test("FAMA labelled facility name wins over another FAC line", () => {
  const f = parseFamaForm("OTHER PLANT CO (FAC-000002)\nFACILITY NAME: RIGHT CO (FAC-000001)\n");
  assert.equal(f.name, "RIGHT CO");
  assert.equal(f.number, "FAC-000001");
});

test("FAMA two FAC lines and no label → name and number null", () => {
  const f = parseFamaForm("ONE CO (FAC-000001)\nTWO CO (FAC-000002)\n");
  assert.equal(f.name, null);
  assert.equal(f.number, null);
});

test("FAMA ID with suffix keeps the token", () => {
  assert.equal(parseFamaForm("FAMA ID: 1WSJUPOCR6TX extra\n").formReference, "1WSJUPOCR6TX");
});

test("FAMA ID fallback ignores bare tokens when no FAMA ID label exists", () => {
  assert.equal(parseFamaForm("ACME CO (FAC-000001)\nAB12CD34EF56\n").formReference, null);
});

test("FAMA ID fallback refuses two bare tokens", () => {
  assert.equal(parseFamaForm("FAMA ID\nIssuance Date\nAB12CD34EF56\nZZ99YY88XX77\n").formReference, null);
});

test("FAMA two bare dates → issuedOn null", () => {
  assert.equal(parseFamaForm("Issuance Date\n03/04/2026\n01/01/2020\n").issuedOn, null);
  assert.equal(parseFamaForm("Issuance Date\nExpiration Date\n03/04/2027\n").issuedOn, null);
});

test("FAMA Expires Date label parsed", () => {
  assert.equal(parseFamaForm("Expires Date: 03/04/2027\n").expiresOn, "2027-03-04");
});

test("FAMA alias fallback excludes the name, the facility line split, duplicates", () => {
  const f = parseFamaForm(FAMA_OUT_OF_ORDER + "SAMPLE GIFTS PRODUCTS CO., LTD.\nPOP CREATIONS INC (VEN-000123)\n");
  assert.deepEqual(f.aliases, ["Sample Gifts Products Co., Ltd."]);
  const g = parseFamaForm(FAMA_OUT_OF_ORDER + "EXAMPLE TOYS CO., LTD\n");
  assert.deepEqual(g.aliases, ["Sample Gifts Products Co., Ltd."]);
});

// Issue #1341 findings.
test("nbcu keeps letter prefix", () => {
  assert.equal(parseNbcuLmsForm("Manufacturer Code: ABC12345\n").number, "ABC12345");
  assert.equal(parseNbcuLmsForm("Manufacturer Code: abc12345\n").number, "ABC12345");
});

test("nbcu normalises spaced dash", () => {
  assert.equal(parseNbcuLmsForm("Manufacturer Code: l - 12813\n").number, "L-12813");
  assert.equal(parseNbcuLmsForm("Manufacturer Code: 12813\n").number, "12813");
});

test("unknown program throws", () => {
  assert.throws(() => parseFactoryApprovalForm("warner", LMS), UnsupportedProgramError);
  assert.throws(() => parseFactoryApprovalForm(undefined, LMS), /unsupported program/);
  assert.equal(parseFactoryApprovalForm("nbcu", LMS).number, "L-12813");
});

test("a label followed by another label still finds a later occurrence", () => {
  const f = parseNbcuLmsForm("Issued Date:\nApproval Expiration Date:\nIssued Date: May 28, 2026\n");
  assert.equal(f.issuedOn, "2026-05-28");
});

test("nbcu code does not join a word to the number (#1675)", () => {
  assert.equal(parseNbcuLmsForm("Manufacturer Code: ID 12813\n").number, "12813");
});

test("over-long name is dropped before completion (#1675)", () => {
  const f = parseFactoryApprovalForm("nbcu", `Manufacturer Name: ${"x".repeat(301)}\nManufacturer Code: L-12813\n`);
  assert.equal(f.name, null);
  assert.equal(f.number, "L-12813");
});

test("unrelated digits in the manufacturer code field are ignored", () => {
  assert.equal(parseNbcuLmsForm("Manufacturer Code: pending since 2025").number, null);
});
