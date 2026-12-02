import { describe, expect, it } from "vitest";
import { classifySignError, isSupportedProgram, isWindowsAgent, OCR_TEXT_MAX_CHARS, sanitizeCompletion } from "./factory-approval-payload";

describe("factory approval routes (#1341)", () => {
  it("non-windows agent gets 403", () => {
    expect(isWindowsAgent("windows-render")).toBe(true);
    expect(isWindowsAgent("bridge")).toBe(false);
    expect(isWindowsAgent(undefined)).toBe(false);
  });

  it("only disney and nbcu are supported programs", () => {
    expect(isSupportedProgram("disney")).toBe(true);
    expect(isSupportedProgram("nbcu")).toBe(true);
    expect(isSupportedProgram("warner")).toBe(false);
  });

  it("classifySignError: missing object is permanent, other errors retried until attempt 3", () => {
    expect(classifySignError("Object not found", 1)).toBe("permanent");
    expect(classifySignError("fetch failed", 1)).toBe("retry");
    expect(classifySignError("fetch failed", 2)).toBe("retry");
    expect(classifySignError("fetch failed", 3)).toBe("permanent");
  });

  it("ocr_text capped at 200000 chars", () => {
    const c = sanitizeCompletion({ form_id: "f", ocr_text: "x".repeat(10_000_000) });
    expect(c.ocrText?.length).toBe(OCR_TEXT_MAX_CHARS);
  });

  it("aliases trimmed, deduped, max 10, each at most 200", () => {
    const many = Array.from({ length: 10_000 }, (_, i) => `Alias ${i}`);
    expect(sanitizeCompletion({ form_id: "f", aliases: ["  A ", "a", "", "   ", 5, "z".repeat(500), ...many] }).aliases)
      .toEqual(["A", "z".repeat(200), ...many.slice(0, 8)]);
    expect(sanitizeCompletion({ form_id: "f", aliases: ["", " "] }).aliases).toBeNull();
  });

  it("over-long name/number/reference become null, bad dates become null", () => {
    const c = sanitizeCompletion({
      form_id: "f",
      name: "n".repeat(301),
      number: "1".repeat(41),
      form_reference: "r".repeat(41),
      expires_on: "May 2027",
      issued_on: "2026-05-28",
    });
    expect([c.name, c.number, c.formReference, c.expiresOn]).toEqual([null, null, null, null]);
    expect(c.issuedOn).toBe("2026-05-28");
  });

  it("impossible calendar dates become null (#1675)", () => {
    const c = sanitizeCompletion({ form_id: "f", expires_on: "2026-02-31", issued_on: "2024-02-29" });
    expect(c.expiresOn).toBeNull();
    expect(c.issuedOn).toBe("2024-02-29");
  });

  it("form_id required", () => {
    expect(sanitizeCompletion({}).formId).toBeNull();
  });
});
