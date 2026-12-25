import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyCallers } from "./find-rpc-callers.mjs";

const OVERVIEW = [
  "counts", "email_counts", "email_volume", "pending_approvals",
  "pipeline_stages", "recent_meetings", "recent_unrouted",
].map((n) => `api.crm_overview_${n}`);

function classify(t, source, functions, file = "api.ts") {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "rpc-callers-"));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  fs.writeFileSync(path.join(repo, file), source);
  return classifyCallers(functions, [repo]).map((r) => r.status);
}

// The PopCRM wrapper that the original search missed.
const WRAPPER = `async function overviewRows(fn: string, args?: Row) {
  const { data } = await anyDb.schema('api').rpc(fn, args ?? {})
  return data
}`;

test("wrapped rpc names are classified caller-unknown", (t) => {
  assert.deepEqual(classify(t, WRAPPER, OVERVIEW), OVERVIEW.map(() => "caller-unknown"));
});

test("a wrapper naming its schema leaves other schemas alone; one that does not affects all", (t) => {
  assert.deepEqual(classify(t, WRAPPER, ["public.foo"]), ["no-caller-found"]);
  assert.deepEqual(classify(t, "db.rpc(fn, params)", ["public.foo", "api.bar"]), ["caller-unknown", "caller-unknown"]);
});

test("every non-literal form fails closed", (t) => {
  for (const source of [
    "db.rpc(ok ? 'a' : 'b')",
    "db.rpc(`pre_${kind}_list`)",
    "db.rpc('pre_' + kind)",
    "const call = db.rpc.bind(db)",
    "db['rpc'](fn)",
    "db?.rpc(fn)",
    "fetch(`${url}/rest/v1/rpc/${fn}`)",
  ]) assert.deepEqual(classify(t, source, ["public.foo"]), ["caller-unknown"], source);
});

test("a partial RPC address is unknown even when its prefix matches a function", (t) => {
  for (const source of ["fetch(`/rpc/crm_overview_${kind}`)", "fetch('/rpc/crm_overview_' + kind)"]) {
    assert.deepEqual(classify(t, source, ["api.crm_overview_counts", "api.crm_overview_"]),
      ["caller-unknown", "caller-unknown"]);
  }
});

test("direct SQL calls are found by qualified name", (t) => {
  assert.deepEqual(classify(t, 'SELECT api.foo(), "api"."bar" (1);', ["api.foo", "api.bar", "public.foo"], "query.sql"),
    ["caller-found", "caller-found", "no-caller-found"]);
});

test("a name that is only quoted is unknown, never no caller", (t) => {
  assert.deepEqual(classify(t, "run('foo')", ["public.foo"]), ["caller-unknown"]);
});

test("literal calls are found and unrelated literal calls are not", (t) => {
  for (const source of ["db.rpc('foo')", "db\n  .rpc<Row[]>(\n  'foo', {})", "fetch('/rest/v1/rpc/foo')"]) {
    assert.deepEqual(classify(t, source, ["public.foo", "public.bar"]), ["caller-found", "no-caller-found"], source);
  }
});

test("a scan of nothing is an error, not a clean result", (t) => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "rpc-callers-"));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  assert.throws(() => classifyCallers(["public.foo"], [empty]), /proves nothing/);
  assert.throws(() => classifyCallers(["public.foo"], []), /repository/);
});
