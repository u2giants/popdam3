import { beforeEach, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("react", () => ({ useCallback: (callback: unknown) => callback }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "synthetic" } } }) }, functions: { invoke } },
}));

import { useAdminApi } from "../../../src/hooks/useAdminApi.ts";

/** What the website's client returns for an error answer of a function. */
function answer(status: number, error: string) {
  return {
    data: null,
    error: { message: "Edge Function returned a non-2xx status code", context: new Response(JSON.stringify({ ok: false, error }), { status }) },
  };
}

beforeEach(() => {
  invoke.mockReset();
});

it("does not repeat a request that was refused as wrong", async () => {
  invoke.mockImplementation(async () => answer(400, "Missing required string field: agent_id"));
  await expect(useAdminApi().call("revoke-agent")).rejects.toThrow("[400] Missing required string field: agent_id");
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("still repeats a fault on our side", async () => {
  invoke.mockImplementationOnce(async () => answer(500, "Something went wrong.")).mockImplementationOnce(async () => ({ data: { ok: true }, error: null }));
  await expect(useAdminApi().call("list-agents")).resolves.toEqual({ ok: true });
  expect(invoke).toHaveBeenCalledTimes(2);
});
