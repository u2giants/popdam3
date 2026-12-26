import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { db } from "./supabase.js";

/** Answers each request with the next of these errors, then with success. Returns the bodies sent. */
function database(t: TestContext, ...codes: string[]) {
  const sent: unknown[] = [];
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(init?.body);
    const code = codes.shift();
    return code ? Response.json({ code, message: "refused" }, { status: 500 }) : new Response(null, { status: 204 });
  });
  return sent;
}
const save = () => db().from("admin_config").update({ value: { a: 1 } }).eq("key", "k");

test("a save cancelled by a deadlock is sent again, unchanged", async (t) => {
  const sent = database(t, "40P01", "40P01");
  assert.equal((await save()).error, null);
  assert.deepEqual(sent, Array(3).fill(JSON.stringify({ value: { a: 1 } })));
});

test("a deadlock that keeps coming back is reported", async (t) => {
  const sent = database(t, ...Array(9).fill("40P01"));
  assert.equal((await save()).error?.code, "40P01");
  assert.equal(sent.length, 4);
});

test("no other error is sent again", async (t) => {
  for (const code of ["57014", "23505", "XX000"]) {
    const sent = database(t, code);
    assert.equal((await save()).error?.code, code);
    assert.equal(sent.length, 1);
    t.mock.restoreAll();
  }
});
