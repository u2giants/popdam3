import assert from "node:assert/strict";
import test from "node:test";
import { filesToCheck, findDroppedErrors, increaseForFile } from "./check-dropped-db-errors.mjs";

const lines = (text) =>
  findDroppedErrors("example.ts", text).map((found) => found.line);
const reported = (text) =>
  assert.deepEqual(lines(`async function f(db: any) {\n${text}\n}`), [2], text);
const accepted = (text) =>
  assert.deepEqual(lines(`async function f(db: any) {\n${text}\n}`), [], text);

test("reports a database call whose error is dropped", () => {
  reported('const { data } = await db.from("assets").select("id");');
  reported('await db.from("assets").update({ a: 1 }).eq("id", 1);');
  reported('await db.rpc("refresh");');
  reported('const rows = (await db.from("assets").select("id")).data;');
  reported(
    'const result = await db.from("assets").select("id"); return result.data;',
  );
  reported(
    'const [{ data }, { error }] = await Promise.all([db.from("a").select("id"), db.from("b").select("id")]); return [data, error];',
  );
  reported(
    'let query = db.from("assets").select("id"); query = query.eq("id", 1); const { data } = await query;',
  );
});

test("accepts a call whose error is read or passed on", () => {
  accepted(
    'const { data, error } = await db.from("assets").select("id"); if (error) throw error; return data;',
  );
  accepted(
    'const { error: readError } = await db.from("assets").select("id"); return readError;',
  );
  accepted(
    'const row = rowOrThrow(await db.from("assets").select("id").maybeSingle(), "the file"); return row;',
  );
  accepted(
    'okOrThrow(await db.from("assets").delete().eq("id", 1), "the file");',
  );
  accepted(
    'const result = await db.from("assets").select("id"); if (result.error) throw result.error;',
  );
  accepted('return await db.from("assets").select("id");');
});

test("ignores calls that are not database queries", () => {
  accepted('const { data } = await db.storage.from("bucket").download("a");');
  accepted("const { data } = await loadSettings();");
  accepted("const list = Array.from(new Set([1])); await Promise.all(list);");
});

test("accepts a dropped error only with a reason", () => {
  accepted(
    '// db-error-ok: a missed cache entry is written next time\nawait db.from("cache").upsert({ a: 1 });',
  );
  assert.equal(
    lines(
      'async function f(db: any) {\n// db-error-ok:\nawait db.from("cache").upsert({ a: 1 });\n}',
    ).length,
    1,
  );
});

test("checks application code and leaves tests out", () => {
  const files = filesToCheck();
  assert.ok(files.includes("supabase/functions/agent-api/index.ts"));
  assert.ok(files.some((file) => file.startsWith("apps/worker/src/")));
  assert.ok(files.every((file) => !/\.test\.tsx?$/.test(file)));
});

test("requires a use of the error even when unpacked later", () => {
  reported('const { data, error } = await db.rpc("read"); return data;');
  reported('const { error: err } = await db.rpc("read"); return other.err;');
  reported('const r = await db.rpc("read"); const { data } = r; return data;');
  reported('const r = await db.rpc("read"); const { error } = r;');
  accepted('const r = await db.rpc("read"); const { data } = r; if (r.error) throw r.error;');
  accepted('const r = await db.rpc("read"); const { error: err } = r; return err;');
  accepted('const { error } = await db.rpc("read"); return { error };');
});

test("reports only increases over each file’s stored count", () => {
  const baseline = { "a.ts": 1, "b.ts": 2 };
  const call = 'await db.rpc("read");';
  const increase = (file, count) =>
    increaseForFile(file, findDroppedErrors(file, call.repeat(count)), baseline);
  assert.equal(increase("a.ts", 1), 0);
  assert.equal(increase("b.ts", 1), 0);
  assert.equal(increase("a.ts", 2), 1);
  assert.equal(increase("new.ts", 2), 2);
});
