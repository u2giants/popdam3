import { beforeEach, describe, expect, it } from "vitest";
import { cancel, claimFor, enqueue, finish, MAX_RESULT_CHARACTERS, progress } from "./agent-requests.ts";
import { FailingDb } from "./failing-db-harness.ts";

/** The database functions themselves are tested in popcre/shared-db. */
const agent = { id: "agent-1" };
const request = { id: "r1", tries: 2 };
let db: FailingDb;
let calls: Array<Record<string, unknown>>;
const answer = (name: string, reply: unknown) => {
  db.rpcs[name] = (args) => (calls.push(args), reply);
};
beforeEach(() => {
  db = new FailingDb();
  calls = [];
});

describe("enqueue", () => {
  it("adds a request for the named agent type", async () => {
    answer("enqueue_agent_request", [{ request_id: "r1", created: true }]);
    expect(await enqueue(db.client, "PDF_TEXT_SAMPLE", { size: 1 }, { agentType: "bridge", requestedBy: "user-1" }))
      .toEqual({ id: "r1", created: true });
    expect(calls).toEqual([{
      p_kind: "PDF_TEXT_SAMPLE",
      p_payload: { size: 1 },
      p_target_agent_type: "bridge",
      p_target_agent_id: null,
      p_requested_by: "user-1",
    }]);
  });

  it("says when the kind already has an open request", async () => {
    answer("enqueue_agent_request", [{ request_id: "r1", created: false }]);
    expect(await enqueue(db.client, "TIFF_SCAN", {})).toEqual({ id: "r1", created: false });
  });

  it("never reports success without an answer", async () => {
    answer("enqueue_agent_request", null);
    await expect(enqueue(db.client, "TIFF_SCAN", {})).rejects.toThrow("Could not save the TIFF_SCAN request");
  });
});

describe("claimFor", () => {
  it("returns the requests the agent took", async () => {
    answer("claim_agent_requests", [
      { request_id: "r1", kind: "SCAN", payload: { a: 1 }, tries: 1, lease_ends_at: "2026-06-01T12:10:00Z" },
    ]);
    expect(await claimFor(db.client, agent, ["SCAN", "PDF_TEXT_SAMPLE"], ["PDF_TEXT_SAMPLE"])).toEqual([
      { id: "r1", kind: "SCAN", payload: { a: 1 }, tries: 1 },
    ]);
    expect(calls).toEqual([
      { p_agent_id: "agent-1", p_kinds: ["SCAN", "PDF_TEXT_SAMPLE"], p_only_if_named: ["PDF_TEXT_SAMPLE"] },
    ]);
  });

  it("returns an empty list when nothing waits", async () => {
    answer("claim_agent_requests", []);
    expect(await claimFor(db.client, agent, ["SCAN"])).toEqual([]);
  });
});

it("progress says whether the agent still holds the request", async () => {
  answer("renew_agent_request", true);
  expect(await progress(db.client, request, agent, { processed: 2 })).toBe(true);
  expect(calls).toEqual([{ p_request_id: "r1", p_agent_id: "agent-1", p_progress: { processed: 2 }, p_try: 2 }]);
  answer("renew_agent_request", false);
  expect(await progress(db.client, { id: "r1" }, agent)).toBe(false);
  expect(calls.at(-1)).toMatchObject({ p_progress: null, p_try: null });
});

describe("finish", () => {
  it("saves the result, and accepts the same finish twice", async () => {
    answer("finish_agent_request", "finished");
    expect(await finish(db.client, request, agent, { result: { found: 3 } })).toEqual({ state: "finished" });
    expect(calls).toEqual([
      { p_request_id: "r1", p_agent_id: "agent-1", p_status: "done", p_result: { found: 3 }, p_error: null, p_try: 2 },
    ]);
    answer("finish_agent_request", "already");
    expect(await finish(db.client, request, agent, { result: { found: 3 } })).toEqual({ state: "already" });
  });

  it("saves the agent's error", async () => {
    answer("finish_agent_request", "finished");
    expect(await finish(db.client, request, agent, { error: "disk full" })).toEqual({ state: "finished" });
    expect(calls).toMatchObject([{ p_status: "failed", p_result: null, p_error: "disk full" }]);
  });

  it("is refused when the agent does not hold the request", async () => {
    answer("finish_agent_request", "refused");
    expect(await finish(db.client, request, agent, { result: {} }))
      .toEqual({ state: "refused", reason: "The agent no longer holds this request." });
  });

  it.each([
    ["missing", undefined, "The agent's result is not an object."],
    ["a list", [1], "The agent's result is not an object."],
    ["text", "done", "The agent's result is not an object."],
    ["too large", { text: "x".repeat(MAX_RESULT_CHARACTERS) }, "The agent's result is too large."],
  ])("oversized or malformed result is refused with a reason: %s", async (_name, result, reason) => {
    answer("finish_agent_request", "finished");
    expect(await finish(db.client, request, agent, { result })).toEqual({ state: "refused", reason });
    expect(calls).toMatchObject([{ p_status: "failed", p_result: null, p_error: reason }]);
  });
});

it("cancel says whether the request was still open", async () => {
  answer("cancel_agent_request", true);
  expect(await cancel(db.client, "r1", "Stopped by a user")).toBe(true);
  expect(calls).toEqual([{ p_request_id: "r1", p_reason: "Stopped by a user" }]);
  answer("cancel_agent_request", false);
  expect(await cancel(db.client, "r1", "Stopped by a user")).toBe(false);
});

it.each<[string, () => Promise<unknown>]>([
  ["enqueue_agent_request", () => enqueue(db.client, "SCAN", {})],
  ["claim_agent_requests", () => claimFor(db.client, agent, ["SCAN"])],
  ["renew_agent_request", () => progress(db.client, request, agent)],
  ["finish_agent_request", () => finish(db.client, request, agent, { result: {} })],
  ["cancel_agent_request", () => cancel(db.client, "r1", "stop")],
])("a database error in %s is reported without row contents", async (name, call) => {
  db.fail("rpc", name);
  const error = await call().then(() => null, (e: Error) => e);
  expect(error?.message).toContain("database error 57014");
  expect(error?.message).not.toContain("secret-row");
});
