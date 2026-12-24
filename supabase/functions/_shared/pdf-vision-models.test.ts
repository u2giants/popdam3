import { describe, expect, it } from "vitest";
import { pdfVisionModels, pdfVisionModelToRun } from "./pdf-vision-models.ts";

const legacy = { pdf_extraction: "old/primary", pdf_extraction_fallback: "old/backup" };

describe("PDF page-reading models", () => {
  it("takes primary and fallback from the portal, and a cleared portal fallback stays cleared", () => {
    const row = { feature_key: "pdf_extraction", primary_model: "new/primary", fallback_model: "new/backup" };
    expect(pdfVisionModels([row], legacy, null)).toEqual({ primary: "new/primary", fallback: "new/backup", sample: "" });
    expect(pdfVisionModels([{ ...row, fallback_model: null }], legacy, null).fallback).toBe("");
  });

  it("uses the older settings only where the portal has no row", () => {
    const old = { ai_vision_model_id: "old/sample" };
    expect(pdfVisionModels(null, legacy, old)).toEqual({ primary: "old/primary", fallback: "old/backup", sample: "old/sample" });
    expect(pdfVisionModels([{ feature_key: "pdf_sample_vision", primary_model: "new/sample" }], null, old).sample).toBe("new/sample");
  });

  it("runs only a selected model, and the sample model when it is the only one set", () => {
    const models = { primary: "", fallback: "", sample: "meta-direct/sample" };
    expect(pdfVisionModelToRun(models, "meta-direct/sample")).toBe("meta-direct/sample");
    expect(pdfVisionModelToRun(models, undefined)).toBe("meta-direct/sample");
    expect(pdfVisionModelToRun(models, "meta-direct/other")).toBeNull();
    expect(pdfVisionModelToRun({ primary: "", fallback: "", sample: "" }, undefined)).toBeNull();
  });
});
