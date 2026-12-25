import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: typeof state.handler) => (state.handler = handler) }));
vi.stubGlobal("Deno", { env: { get: () => undefined } });

import { okOrThrow } from "./db-result.ts";
import { corsServe, json } from "./http.ts";
import { readJsonObject } from "./request-error.ts";
import { requireCanonicalRelativePath, requireCount, requireNumber, requireString, requireTimestamp } from "./validators.ts";

type Body = Record<string, unknown>;

async function send(check: (body: Body) => unknown, body: string, options?: { allowEmpty: boolean }) {
  corsServe(async (req) => {
    check(await readJsonObject(req, options));
    return json({ ok: true });
  });
  const res = await state.handler(new Request("https://project.example/admin-api", { method: "POST", body }));
  return { status: res.status, ...await res.json() };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it.each([
  ["missing", "{}"],
  ["blank", '{"name":"  "}'],
  ["of the wrong type", '{"name":7}'],
])("answers 400 naming a field that is %s", async (_how, body) => {
  expect(await send((b) => requireString(b, "name"), body)).toEqual({ status: 400, ok: false, error: "Missing required string field: name" });
});

it.each([
  ["a number", (b: Body) => requireNumber(b, "x")],
  ["a count", (b: Body) => requireCount(b, "x")],
  ["a date", (b: Body) => requireTimestamp(b, "x")],
  ["a path", (b: Body) => requireCanonicalRelativePath(b, "x")],
])("answers 400 naming the field when %s is wrong", async (_kind, check) => {
  const answer = await send(check, '{"x":"a//b"}');
  expect(answer.status).toBe(400);
  expect(answer.error).toContain("x ");
});

it.each(["not json", "", "[1]", "null", '"text"'])("answers 400 to the body %j", async (body) => {
  expect((await send(() => {}, body)).status).toBe(400);
});

it("accepts an empty body where the action needs none", async () => {
  expect(await send((b) => expect(b).toEqual({}), "", { allowEmpty: true })).toEqual({ status: 200, ok: true });
});

it("answers 500 to a database fault, with its code and a reference", async () => {
  const answer = await send(() => okOrThrow({ error: { code: "57014", message: "private" } as { code: string } }, "the check-out"), "{}");
  expect(answer.status).toBe(500);
  expect(answer.error).toMatch(/^Could not save the check-out \(database error 57014\)\. Reference: [0-9a-f-]{36}$/);
});
