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

  it("sends only the error category, stack coordinates, path without its query, and commit", async () => {
    const { reportError } = await pageLoad();
    const error = new TypeError("Alice entered secret-token");
    error.stack = "TypeError: Alice entered secret-token\n    at Alice (https://example.org/private.js:10:23)\nfn@https://example.org/app.js:20:5";
    await reportError(error);
    expect(sent()).toEqual([{
      name: "report-client-error",
      message: "TypeError",
      stack: "at 10:23\nat 20:5",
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

  it("withholds thrown values, custom names and object messages, and bounds the stack", async () => {
    const { reportError } = await pageLoad();
    const error = new Error("typed text");
    error.name = "Alice";
    error.stack = "at Alice (https://example.org/app.js:123:45)\n".repeat(500);
    await reportError(error);
    await reportError({ message: "secret-token", details: "row contents" });
    await reportError("typed text");
    expect(sent()[0].stack).toHaveLength(2_000);
    expect(sent().map((r) => r.message)).toEqual(["Error", "Error", "Error"]);
    expect(JSON.stringify(sent())).not.toMatch(/Alice|secret-token|row contents|typed text/);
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
    window.dispatchEvent(new ErrorEvent("error", { message: "click failed", error: new TypeError("click failed") }));
    window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: new RangeError("await failed") }));
    await vi.waitFor(() => expect(sent().map((r) => r.message)).toEqual(["TypeError", "RangeError"]));
  });
});
