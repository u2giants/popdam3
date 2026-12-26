import { afterEach, expect, it, vi } from "vitest";
import { logger } from "./logger.ts";
import { newRequestContext, runWithRequestContext, setRequestAction } from "./request-context.ts";

function capture(level: "info" | "warn" | "error", run: () => void): { raw: string; line: Record<string, unknown> } {
  const spy = vi.spyOn(console, level).mockImplementation(() => {});
  run();
  expect(spy).toHaveBeenCalledTimes(1);
  const raw = spy.mock.calls[0][0] as string;
  spy.mockRestore();
  return { raw, line: JSON.parse(raw) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

it.each(["info", "warn", "error"] as const)("writes one JSON line at level %s", (level) => {
  const { line } = capture(level, () => logger[level]("saved", { count: 2 }));
  expect(line).toMatchObject({ level, msg: "saved", count: 2 });
  expect(line.ts).toMatch(/^\d{4}-\d\d-\d\dT/);
});

it("carries the function, request id and action, which meta cannot replace", () => {
  const context = newRequestContext("https://project.example/functions/v1/agent-api");
  const { line } = capture("info", () =>
    runWithRequestContext(context, () => {
      setRequestAction("heartbeat");
      logger.info("hello", { request_id: "fake", level: "fake" });
    }));
  expect(line).toMatchObject({ level: "info", fn: "agent-api", request_id: context.requestId, action: "heartbeat" });
});

it("does not write an action that is not a plain name", () => {
  const { line } = capture("info", () =>
    runWithRequestContext(newRequestContext("https://project.example/admin-api"), () => {
      setRequestAction("red\nflowers");
      logger.info("hello");
    }));
  expect(line.action).toBe("unknown");
});

it("writes an Error with its message and place, and a database error without its row", () => {
  const thrown = capture("error", () => logger.error("failed", { error: new TypeError("bad value") }));
  expect(thrown.line.error).toMatchObject({ name: "TypeError", message: "bad value" });
  expect((thrown.line.error as { stack: string }).stack).toContain("logger.test.ts");
  const database = capture("error", () => logger.error("failed", { error: { message: "duplicate key", code: "23505", details: "Key (sku)=(A1)", hint: "h" } }));
  expect(database.line.error).toEqual({ message: "duplicate key", code: "23505" });
});

it("masks addresses, tokens and keys, and stays on one line", () => {
  const { raw } = capture("warn", () =>
    logger.warn("line one\nline two for alice.smith@example.com", {
      nested: {
        list: ["Bearer abc.def", "eyJhbGciOi.eyJzdWIi.sig"],
        apiKey: "plain-value",
        agent_key: "plain-value",
        "x-agent-key": "plain-value",
        bootstrap_token: "plain-value",
      },
      url: "https://files.example/a.png?signature=plain-value",
    }));
  expect(raw).not.toContain("\n");
  expect(raw).toContain("a***@example.com");
  expect(raw).not.toMatch(/alice|abc\.def|eyJ|plain-value/);
});

it("cuts a very long text quickly, without leaving half a value", () => {
  const started = performance.now();
  const { line } = capture("error", () =>
    logger.error("failed", {
      error: new Error(`invalid input syntax for type uuid: "${"a".repeat(1_000_000)}"`),
      address: `${"word ".repeat(398)}alice.smith@example.com and more`.padEnd(3_000, " x"),
      solid: "k".repeat(5_000),
    }));
  expect(performance.now() - started).toBeLessThan(1_000);
  expect((line.error as { message: string }).message).toMatch(/^invalid input syntax for type uuid:\.\.\. <\d+ characters>$/);
  expect(line.address).not.toContain("alice");
  expect(line.solid).toBe("... <5000 characters>");
});

it("writes a circular, deep or unusual object", () => {
  const loop: Record<string, unknown> = { size: BigInt(10), when: new Date(0), none: null };
  loop.self = loop;
  const { line } = capture("info", () => logger.info("odd", { loop }));
  expect(line.loop).toEqual({ size: "10", when: "1970-01-01T00:00:00.000Z", none: null, self: "<circular>" });
});
