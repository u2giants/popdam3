import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: typeof state.handler) => (state.handler = handler) }));
vi.stubGlobal("Deno", { env: { get: () => undefined } });

import { corsServe, err, json } from "./http.ts";
import { setRequestAction } from "./request-context.ts";

const SITE = "https://dam.designflow.app";
const ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
let lines: Record<string, unknown>[];

function call(handler: (req: Request) => Promise<Response>, headers: Record<string, string> = { Origin: SITE }, method = "POST") {
  corsServe(handler);
  return state.handler(new Request("https://project.example/helper-api/checkouts", { method, headers }));
}

beforeEach(() => {
  lines = [];
  vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(JSON.parse(line)));
});

it.each([
  ["throws", () => {
    throw new Error('relation "assets" is missing');
  }],
  ["rejects", () => Promise.reject(new Error('relation "assets" is missing'))],
  ["rejects with a database error object", () => Promise.reject({ message: 'relation "assets" is missing', code: "42P01", details: "private row" })],
  ["answers nothing", () => Promise.resolve(undefined as unknown as Response)],
])("answers a readable 500 when the handler %s", async (_name, handler) => {
  const res = await call(handler);
  const id = res.headers.get("X-Request-Id")!;
  expect(res.status).toBe(500);
  expect(id).toMatch(ID);
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
  expect(res.headers.get("Access-Control-Expose-Headers")).toContain("X-Request-Id");
  expect(await res.json()).toEqual({ ok: false, error: `Something went wrong. Please try again. Reference: ${id}` });
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ level: "error", fn: "helper-api", request_id: id, status: 500 });
  expect(JSON.stringify(lines)).not.toContain("private row");
});

it("sends no browser headers to a refused origin, on errors too", async () => {
  const res = await call(() => Promise.reject(new Error("x")), { Origin: "https://elsewhere.example" });
  expect(res.status).toBe(500);
  expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  expect(res.headers.get("Vary")).toBe("Origin");
});

it("adds the id to a normal answer and logs nothing", async () => {
  const res = await call(() => Promise.resolve(json({ ok: true })));
  expect(res.status).toBe(200);
  expect(res.headers.get("X-Request-Id")).toMatch(ID);
  expect(res.headers.get("Access-Control-Allow-Origin")).toBe(SITE);
  expect(await res.json()).toEqual({ ok: true });
  expect(lines).toEqual([]);
});

it("answers a preflight with the id and without the handler", async () => {
  const handler = vi.fn();
  const res = await call(handler, { Origin: SITE }, "OPTIONS");
  expect(res.status).toBe(200);
  expect(res.headers.get("X-Request-Id")).toMatch(ID);
  expect(handler).not.toHaveBeenCalled();
});

it("logs why a fault was answered, with the action", async () => {
  const res = await call(() => {
    setRequestAction("open");
    return Promise.resolve(err("Could not read the checkout", 503));
  });
  expect(await res.json()).toEqual({ ok: false, error: "Could not read the checkout" });
  expect(lines).toMatchObject([{ status: 503, reason: "Could not read the checkout", action: "open", request_id: res.headers.get("X-Request-Id") }]);
});

it("passes a streamed answer through without reading it", async () => {
  let pulls = 0;
  const stream = new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(new TextEncoder().encode(`row${pulls}\n`));
      if (pulls === 3) controller.close();
    },
  }, { highWaterMark: 0 });
  const res = await call(() => Promise.resolve(new Response(stream, { headers: { "Content-Disposition": "attachment" } })));
  expect(pulls).toBe(0);
  expect(res.headers.get("Content-Disposition")).toBe("attachment");
  expect(await res.text()).toBe("row1\nrow2\nrow3\n");
});

it("ignores an id sent by the caller", async () => {
  const res = await call(() => Promise.resolve(json({})), { Origin: SITE, "X-Request-Id": "a".repeat(500) });
  expect(res.headers.get("X-Request-Id")).toMatch(ID);
});

it("keeps the ids of requests that run together apart", async () => {
  corsServe(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return err("busy", 503);
  });
  const answers = await Promise.all([1, 2, 3].map(() => state.handler(new Request("https://project.example/admin-api", { method: "POST" }))));
  const ids = answers.map((a) => a.headers.get("X-Request-Id"));
  expect(new Set(ids).size).toBe(3);
  expect(lines.map((l) => l.request_id).sort()).toEqual([...ids].sort());
});
