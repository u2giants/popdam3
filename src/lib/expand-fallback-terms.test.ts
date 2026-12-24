import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc, invoke } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, functions: { invoke } } }));

import { expandFallbackTerms } from "./dam-search";

describe("expandFallbackTerms without spelling (PopSG, #1433)", () => {
  beforeEach(() => {
    rpc.mockReset();
    invoke.mockReset();
  });

  it("still adds every synonym and separator form, and makes no spelling call", async () => {
    rpc.mockResolvedValue({ data: [{ query_text: "sample hero" }], error: null });
    expect(await expandFallbackTerms("SampleHero (large), mat", { spelling: false }))
      .toEqual(["samplehero large mat", "samplehero-large-mat", "sample hero", "sample-hero"]);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not keep a failed synonym lookup: the next search asks again", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
    expect(await expandFallbackTerms("retryhero", { spelling: false })).toEqual(["retryhero"]);
    rpc.mockResolvedValue({ data: [{ query_text: "retry hero" }], error: null });
    expect(await expandFallbackTerms("retryhero", { spelling: false })).toContain("retry hero");
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
