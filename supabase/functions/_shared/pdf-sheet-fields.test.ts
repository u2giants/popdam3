import { describe, expect, it } from "vitest";
import { parsePdfSheetFields, skuFromFilename } from "./pdf-sheet-fields";

const V1 = `MOCKUP
10" X 20" SAMPLE CANVAS
QUICK REFERENCE
STYLE#: VSZ7OABCD01
CORE/STYLE GUIDE USED: Sample Guide
FILES USED: AB_0010 P1, AB 0029.psd
Date: 04/05/2022
Manager: Pat Manager
Designer: Sam Designer
License: Acme
Style#/SKU: VSZ70ABCD01
Description
10" X 20" SAMPLE CANVAS
C Artwork Approved`;

const V2 = `SKU # AAA66ABCD01
CREATIVE DESIGNER
PRODUCT EXAMPLE PHOTO
PRODUCT DESIGN
ROBIN
TECHNICAL DESIGNER
KIM
RETAILER & ON-SHELF
SAMPLE STORE FW26
PRODUCTTYPE
GREYBOARD STORAGE CHEST
WITH MAGNETIC CLOSURE
PRODUCT SIZE
W: 16”X H: 16" X D: 1”
ASSET/STYLE GUIDE
ASSETS: CC100001,
CC100002,
•AB_GE4_0029
out
PACKAGING TYPE
CARDBOARD CORNERS
AND STICKERS
CONSTRUCTION / MATERIALS
190 GSM FABRIC
PACKAGING DESIGN`;

describe("parsePdfSheetFields", () => {
  it("reads the older same-line form and prefers the filename SKU", () => {
    const f = parsePdfSheetFields(V1, "VSZ70ABCD01 tech pack.pdf");
    expect(f).toMatchObject({
      layout: "v1",
      sku: "VSZ70ABCD01",
      sku_source: "filename",
      creative_designer: "Sam Designer",
      manager: "Pat Manager",
      licensor: "Acme",
      style_guide: "Sample Guide",
      description: '10" X 20" SAMPLE CANVAS',
      files_used: ["AB_0010 P1", "AB 0029.psd"],
    });
  });

  it("keeps older-form blanks blank", () => {
    const f = parsePdfSheetFields("CORE/STYLE GUIDE USED:\nFILES USED:\nDimensions\nDesigner:\nLicense: Acme\nDescription\nC Artwork Approved", "x.pdf");
    expect(f.files_used).toEqual([]);
    expect(f.creative_designer).toBeNull();
    expect(f.style_guide).toBeNull();
    expect(f.description).toBeNull();
  });

  it("reads the newer form, skipping non-field headings between title and value", () => {
    const f = parsePdfSheetFields(V2, "AAA66ABCD01_LICENSING SHEET.pdf");
    expect(f).toMatchObject({
      layout: "v2",
      creative_designer: "ROBIN",
      technical_designer: "KIM",
      retailer: "SAMPLE STORE FW26",
      product_type: "GREYBOARD STORAGE CHEST WITH MAGNETIC CLOSURE",
      product_size: 'W: 16”X H: 16" X D: 1”',
      packaging_type: "CARDBOARD CORNERS AND STICKERS",
      materials: "190 GSM FABRIC",
      files_used: ["CC100001", "CC100002", "AB_GE4_0029"],
    });
  });

  it("never takes the next heading as a blank field's value", () => {
    const f = parsePdfSheetFields("CREATIVE DESIGNER\nPRODUCT DESIGN\nTECHNICAL DESIGNER\nKIM\nRETAILER\nPRODUCT TYPE\nCANVAS", "x.pdf");
    expect(f.creative_designer).toBeNull();
    expect(f.technical_designer).toBe("KIM");
    expect(f.retailer).toBeNull();
    expect(f.product_type).toBe("CANVAS");
  });

  it("reads a licensor from either heading and strips the copyright mark", () => {
    expect(parsePdfSheetFields("RETAILER\nX\nLICENSE / LEGAL LINE\n©ACME", "x.pdf").licensor).toBe("ACME");
    expect(parsePdfSheetFields("RETAILER\nX\nLICENSE\nAcme - Sub", "x.pdf").licensor).toBe("Acme - Sub");
  });

  it("strips licensor suffixes on both form layouts and in copyright text", () => {
    expect(parsePdfSheetFields("Designer: X\nLicense: Acme LLC", "x.pdf").licensor).toBe("Acme");
    expect(parsePdfSheetFields("RETAILER\nX\nLICENSE\nAcme LLC", "x.pdf").licensor).toBe("Acme");
    expect(parsePdfSheetFields("RETAILER\nX\nLICENSE / LEGAL LINE\n©Acme, Inc. All Rights Reserved", "x.pdf").licensor).toBe("Acme");
    expect(parsePdfSheetFields("RETAILER\nX\n©Acme All Rights Reserved", "x.pdf").licensor).toBe("Acme");
  });

  it("returns no fields for ordinary documents", () => {
    const f = parsePdfSheetFields("Invoice 123\nTotal due", "invoice.pdf");
    expect(f.layout).toBeNull();
    expect(f.creative_designer).toBeNull();
    expect(f.files_used).toEqual([]);
  });

  it("rejects form text sitting where a value belongs", () => {
    const f = parsePdfSheetFields(
      "CREATIVE DESIGNER\nFACTORY: SEE PAGE 2 FOR CONSTRUCTION DETAILS\nTECHNICAL DESIGNER\n12\n())\nRETAILER\n10\nPRODUCT TYPE\nCANVAS\nPACKAGING TYPE\n©Acme\nAges 4+\nASSET/STYLE GUIDE\nASSETS: AB_0010.ai\nProp 65 Label\n7pt type\n5Warnings.ca.gov",
      "x.pdf",
    );
    expect(f.creative_designer).toBeNull();
    expect(f.technical_designer).toBeNull();
    expect(f.retailer).toBeNull();
    expect(f.packaging_type).toBeNull();
    expect(f.files_used).toEqual(["AB_0010.ai"]);
  });

  it("treats tick-box labels after Description as blank", () => {
    for (const label of ["_] New Submission", "Packaging", "_) Packaging ]", "Other", "Date: 01/02/2026", "PAGE 2 OF 3"]) {
      expect(parsePdfSheetFields(`Designer: X Y\nDescription\n${label}`, "x.pdf").description).toBeNull();
    }
  });

  it("keeps a description that starts with a tick-box word", () => {
    for (const description of ["Packaging includes 2 pieces", "Concept art for FW26"]) {
      expect(parsePdfSheetFields(`Designer: X Y\nDescription\n${description}`, "x.pdf").description).toBe(description);
    }
  });

  it("keeps spaced asset names on a V2 ASSETS line", () => {
    const f = parsePdfSheetFields("RETAILER\nX\nASSET/STYLE GUIDE\nASSETS: AB_0010 P1, AB 0029.psd", "x.pdf");
    expect(f.files_used).toEqual(["AB_0010 P1", "AB 0029.psd"]);
  });

  it("drops form words that share a line with an asset", () => {
    const parseAssets = (value: string) => parsePdfSheetFields(`RETAILER\nX\nASSET/STYLE GUIDE\nASSETS: ${value}`, "x.pdf").files_used;
    expect(parseAssets("AB_0010.ai Prop 65 Label\n12345")).toEqual(["AB_0010.ai"]);
    expect(parseAssets("STYLE GUIDE 2024 PG 12")).toEqual([]);
    expect(parseAssets("7pt type 5Warnings.ca.gov\n12345")).toEqual([]);
  });

  it("does not absorb a number or legal mark after a one-word product type", () => {
    const parseType = (next: string) => parsePdfSheetFields(`PRODUCT TYPE\nCANVAS\n${next}`, "x.pdf").product_type;
    for (const junk of ["12", "©Acme", "Ages 4+"]) {
      expect(parseType(junk)).toBe("CANVAS");
    }
    expect(parseType("WALL ART")).toBe("CANVAS WALL ART");
  });

  it("rejects form text and keeps measurements where a product size belongs", () => {
    const parseSize = (value: string) => parsePdfSheetFields(`PRODUCT SIZE\n${value}`, "x.pdf").product_size;
    for (const junk of ["12", "())", "SEE PAGE 2"]) {
      expect(parseSize(junk)).toBeNull();
    }
    for (const size of ["16 x 20 in", "10 inch", "16×20"]) {
      expect(parseSize(size)).toBe(size);
    }
  });

  it("treats a non-person manager as blank", () => {
    for (const junk of ["N/A", "-", "BATTERY BOX 12"]) {
      expect(parsePdfSheetFields(`Manager: ${junk}`, "x.pdf").manager).toBeNull();
    }
  });

  it("reads assets that follow a legal-line heading", () => {
    const f = parsePdfSheetFields("RETAILER\nX\nASSET/STYLE GUIDE\nLEGAL LINE\nPRODUCT:\nAB_0010.ai", "x.pdf");
    expect(f.files_used).toEqual(["AB_0010.ai"]);
  });

  it("stops collecting assets at legal boilerplate", () => {
    const parseAssets = (value: string) => parsePdfSheetFields(`RETAILER\nX\nASSET/STYLE GUIDE\n${value}`, "x.pdf").files_used;
    expect(parseAssets("LEGAL LINE\nPRODUCT:\nAB_0010.ai\n©2024 Acme Inc. Item 12345\nAB_0011.ai")).toEqual(["AB_0010.ai"]);
    expect(parseAssets("LEGAL LINE\n2024-A1 Legal notice: reproduction prohibited\nAB_0010.ai")).toEqual([]);
    expect(parseAssets("ALL RIGHTS RESERVED 2024-A1\nAB_0010.ai")).toEqual([]);
  });

  it("accepts joint designer credits with a slash but not N/A or view labels", () => {
    expect(parsePdfSheetFields("Designer: ROBIN/KIM", "x.pdf").creative_designer).toBe("ROBIN/KIM");
    for (const placeholder of ["N/A", "n/a", "N / A", "-"]) {
      expect(parsePdfSheetFields(`Designer: ${placeholder}`, "x.pdf").creative_designer).toBeNull();
    }
    const v2 = parsePdfSheetFields("CREATIVE DESIGNER\nN/A\nROBIN/KIM\nTECHNICAL DESIGNER\n3/4 View\nKIM\nRETAILER\nX", "x.pdf");
    expect(v2.creative_designer).toBe("ROBIN/KIM");
    expect(v2.technical_designer).toBe("KIM");
  });

  it("assigns two names read after both designer headings, in order", () => {
    const f = parsePdfSheetFields("CREATIVE DESIGNER\n3/4 View\nTECHNICAL DESIGNER\nROBIN\nTOP\nKIM\nRETAILER\nX", "x.pdf");
    expect(f.creative_designer).toBe("ROBIN");
    expect(f.technical_designer).toBe("KIM");
  });

  it("keeps a single two-line technical designer in one role", () => {
    for (
      const text of [
        "TECHNICAL DESIGNER\nJOHN\nDOE",
        "TECHNICAL DESIGNER\nJOHN\nDOE\nCREATIVE DESIGNER",
      ]
    ) {
      expect(parsePdfSheetFields(text, "x.pdf")).toMatchObject({
        creative_designer: null,
        technical_designer: "JOHN",
      });
    }
  });

  it("reads packaging format and skips packaging notes", () => {
    expect(parsePdfSheetFields("RETAILER\nX\nPACKAGING FORMAT\nJ-CARD", "x.pdf").packaging_type).toBe("J-CARD");
    expect(parsePdfSheetFields("RETAILER\nX\nPACKAGING TYPE\nTHERE’S A BARCODE ON THE BAG\nTRAYBOX", "x.pdf").packaging_type).toBe("TRAYBOX");
  });

  it("rejects a text SKU that is not SKU-shaped", () => {
    const f = parsePdfSheetFields("Designer: X\nStyle#/SKU: N/A", "x.pdf");
    expect(f.sku).toBeNull();
    expect(f.sku_source).toBeNull();
  });

  it("finds the SKU in filenames", () => {
    expect(skuFromFilename("VS162ABCD02 tech pack 090524.pdf")).toBe("VS162ABCD02");
    expect(skuFromFilename("15x20x1.25Glass_techpack copy.pdf")).toBeNull();
  });
});
