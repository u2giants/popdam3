import { describe, expect, it } from "vitest";
import { pdfCoverageTiles } from "./pdfCoverageTiles";

describe("pdfCoverageTiles", () => {
  it("puts every active PDF in one tile, counting unread files as waiting", () => {
    const [active, ...rest] = pdfCoverageTiles({
      active_pdfs: 4446,
      skipped_too_large: 225,
      statuses: { pending: 0, claimed: 0, extracted: 4110, failed: 1, skipped: 313 },
    });
    expect(rest.reduce((sum, [, count]) => sum + count, 0)).toBe(active[1]);
    expect(Object.fromEntries(rest)).toMatchObject({ Waiting: 22, "Too large": 225, "No readable text": 88 });
  });
});
