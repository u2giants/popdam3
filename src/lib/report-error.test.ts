import { beforeEach, describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ getSession: vi.fn(), invoke: vi.fn() }));
vi.mock("@/lib/external-supabase", () => ({
  externalSupabase: { auth: { getSession: client.getSession }, functions: { invoke: client.invoke } },
}));

/** A fresh module is a fresh page load. */
async function pageLoad() {
  vi.resetModules();
  return await import("@/lib/report-error");
}
const sent = () => client.invoke.mock.calls.map(([name, { body }]) => ({ name, ...body }));

describe("reportError", () => {
  beforeEach(() => {
    vi.stubGlobal("__APP_COMMIT__", "aaaaaaa1");
    client.getSession.mockReset().mockResolvedValue({ data: { session: {} } });
    client.invoke.mockReset().mockResolvedValue({ data: null, error: null });
    window.history.replaceState(null, "", "/library?q=typed+text#part");
  });

  it("sends the message, stack, path without its query, and commit", async () => {
    const { reportError } = await pageLoad();
    const error = new TypeError("x is not a function");
    await reportError(error);
    expect(sent()).toEqual([{
      name: "report-client-error",
      message: "TypeError: x is not a function",
      stack: error.stack!.slice(0, 2_000),
      path: "/library",
      commit: "aaaaaaa1",
    }]);
  });

  it("sends at most 5 per page load, and each error once", async () => {
    const { reportError } = await pageLoad();
    await reportError(new Error("again"));
    await reportError(new Error("again"));
    expect(client.invoke).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) await reportError(new Error(`error ${i}`));
    expect(client.invoke).toHaveBeenCalledTimes(5);
  });

  it("takes only the message of a thrown object, and cuts long text", async () => {
    const { reportError } = await pageLoad();
    await reportError({ message: "m".repeat(5_000), details: "row contents" });
    await reportError("typed text");
    await reportError(undefined);
    expect(sent()[0].message).toHaveLength(2_000);
    expect(sent()[1].message).toBe("A value that is not an error was thrown");
    expect(JSON.stringify(sent())).not.toMatch(/row contents|typed text/);
  });

  it("sends nothing when signed out, or for the harmless resize notice", async () => {
    const { reportError } = await pageLoad();
    await reportError({ message: "ResizeObserver loop completed with undelivered notifications." });
    expect(client.getSession).not.toHaveBeenCalled();
    client.getSession.mockResolvedValue({ data: { session: null } });
    await reportError(new Error("x"));
    expect(client.invoke).not.toHaveBeenCalled();
  });

  it("ignores a failed report", async () => {
    const { reportError } = await pageLoad();
    client.invoke.mockRejectedValue(new Error("offline"));
    await expect(reportError(new Error("x"))).resolves.toBeUndefined();
  });

  it("reports uncaught errors and rejections from the window", async () => {
    const { reportUncaughtErrors } = await pageLoad();
    reportUncaughtErrors();
    window.dispatchEvent(new ErrorEvent("error", { message: "click failed", error: new Error("click failed") }));
    window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: new Error("await failed") }));
    await vi.waitFor(() => expect(sent().map((r) => r.message)).toEqual(["Error: click failed", "Error: await failed"]));
  });
});
