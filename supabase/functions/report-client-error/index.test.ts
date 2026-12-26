import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Runs the real handler; only the network edges are replaced.
const state = vi.hoisted(() => ({
  handler: undefined as unknown as (req: Request) => Promise<Response>,
  gate: (() => Promise.resolve({ userId: "u1" })) as () => Promise<{ userId: string } | Response>,
}));

vi.mock("../_shared/http.ts", () => {
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  return {
    json,
    err: (error: string, status = 400) => json({ ok: false, error }, status),
    corsServe: (handler: typeof state.handler) => (state.handler = handler),
  };
});
vi.mock("../_shared/dam-gate.ts", () => ({ requireDamCaller: () => state.gate() }));

await import("./index.ts");

const log = vi.spyOn(console, "error");
const send = (body: string) =>
  state.handler(new Request("https://example.invalid/", { method: "POST", headers: { Origin: "https://dam.designflow.app" }, body }));
const logged = () => JSON.parse(log.mock.calls[0][0] as string);

describe("report-client-error", () => {
  beforeEach(() => {
    state.gate = () => Promise.resolve({ userId: "u1" });
    log.mockReset().mockImplementation(() => {});
  });
  afterEach(() => log.mockReset());

  it("writes one JSON line", async () => {
    const response = await send(JSON.stringify({ message: "TypeError: x\nis not a function", stack: "at a\nat b", path: "/library", commit: "abc1234" }));
    expect(response.status).toBe(200);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).not.toContain("\n");
    expect(logged()).toEqual({
      event: "client_error",
      site: "https://dam.designflow.app",
      commit: "abc1234",
      path: "/library",
      message: "TypeError: x\nis not a function",
      stack: "at a\nat b",
    });
  });

  it.each([401, 403, 503])("returns the access gate's %s and logs nothing", async (status) => {
    state.gate = () => Promise.resolve(Response.json({ ok: false }, { status }));
    expect((await send(JSON.stringify({ message: "x" }))).status).toBe(status);
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ["too large", JSON.stringify({ message: "x".repeat(11_000) }), 413],
    ["not JSON", "<html>", 400],
    ["null", "null", 400],
    ["without a message", "{}", 400],
  ])("refuses a report that is %s and logs nothing", async (_name, body, status) => {
    expect((await send(body)).status).toBe(status);
    expect(log).not.toHaveBeenCalled();
  });

  it("refuses anything but POST", async () => {
    expect((await state.handler(new Request("https://example.invalid/"))).status).toBe(405);
  });

  it("removes queries and fragments from relative addresses", async () => {
    await send(JSON.stringify({ message: "failed at /library#private", path: "/library?q=private", stack: "at (/app.js?q=a:b:10:5)" }));
    expect(logged().path).toBe("/library");
    expect(logged().message).toBe("failed at /library");
    expect(logged().stack).toBe("at (/app.js:10:5)");
  });

  it("masks single-quoted details without treating contractions as quotes", async () => {
    await send(JSON.stringify({ message: "can't parse 'private value' or 'unfinished" }));
    expect(logged().message).toBe("can't parse '<hidden>' or '<hidden>'");
  });

  it("masks addresses, tokens, queries and quoted text, and cuts long text", async () => {
    await send(JSON.stringify({
      message: 'no user jane.doe@example.com for "blue dragon" and eyJhbGciOi.eyJzdWIi.sig-1 "unclosed secret',
      stack: `at https://dam.designflow.app/library?q=dragon&page=2:10:5 ${"y".repeat(3_000)}`,
    }));
    const line = logged();
    expect(line.message).toBe('no user j***@example.com for "<hidden>" and <token> "<hidden>"');
    expect(line.stack).toContain("at https://dam.designflow.app/library:10:5");
    expect(line.stack).toHaveLength(2_000);
    expect(log.mock.calls[0][0]).not.toMatch(/dragon|secret|jane/);
  });
});
