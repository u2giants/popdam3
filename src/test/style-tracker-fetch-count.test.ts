import { beforeEach, describe, expect, it, vi } from "vitest";

const { fromMock, selectMock, eqMock } = vi.hoisted(() => {
  const eqMock = vi.fn();
  const selectMock = vi.fn(() => ({ eq: eqMock }));
  const fromMock = vi.fn(() => ({ select: selectMock }));
  return { fromMock, selectMock, eqMock };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: fromMock,
  },
}));

import { fetchCount } from "@/pages/styles/api";

describe("Master Data fetchCount", () => {
  beforeEach(() => {
    fromMock.mockClear();
    selectMock.mockClear();
    eqMock.mockReset();
  });

  it("queries base table style_tracker_rows with exact head count and source_sheet filter", async () => {
    eqMock.mockResolvedValue({ count: 13173, error: null });

    const total = await fetchCount("License.Style");

    expect(total).toBe(13173);
    expect(fromMock).toHaveBeenCalledWith("style_tracker_rows");
    expect(selectMock).toHaveBeenCalledWith("id", { count: "exact", head: true });
    expect(eqMock).toHaveBeenCalledWith("source_sheet", "License.Style");
  });

  it("returns 0 when count is null and propagates Supabase errors", async () => {
    eqMock.mockResolvedValueOnce({ count: null, error: null });
    await expect(fetchCount("Generic.Style")).resolves.toBe(0);
    expect(eqMock).toHaveBeenLastCalledWith("source_sheet", "Generic.Style");

    const err = new Error("permission denied");
    eqMock.mockResolvedValueOnce({ count: null, error: err });
    await expect(fetchCount("Generic.Style")).rejects.toBe(err);
  });
});
