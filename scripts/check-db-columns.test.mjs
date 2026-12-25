import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findWrongColumns, serverProgram } from "./check-db-columns.mjs";

const client = fileURLToPath(new URL("../supabase/functions/_shared/typed-client.ts", import.meta.url)).replaceAll("\\", "/");

/** The problems found in these statements, as "line: message". */
function check(statements, { head = "" } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "db-columns-"));
  try {
    const file = join(folder, "example.ts");
    writeFileSync(
      file,
      `${head}import type { TypedClient } from "${client}"; declare const db: TypedClient; declare const loose: any; declare const text: string;\n${statements.join("\n")}\n`,
    );
    const { found } = findWrongColumns(serverProgram([file]), folder);
    return found.map(({ line, message }) => `${line - 1}: ${message}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test("reports a name that the Supabase client itself accepts", () => {
  assert.deepEqual(
    check([
      'db.from("assets").select("id").eq("is_deletd", false);',
      'db.from("assets").select("id").order("filenam");',
      'db.from("assets").select("id").or("filenam.is.null,and(id.eq.1,skuu.not.is.null)");',
      'db.from("admin_config").upsert({ key: "a", value: 1, valeu: 2 }, { onConflict: "kee" });',
      'db.from("assets").select("id, style_groups!inner(id)").eq("style_groups.skuu", "a");',
      'db.rpc("update_bulk_operation", { p_op_key: "a", p_op_state: {}, p_only_if_statu: "x" });',
      'db.schema("core").from("licensor").select("id").in("nam", ["a"]);',
    ]),
    [
      '1: eq: "is_deletd" does not exist',
      '2: order: "filenam" does not exist',
      '3: or: "filenam" does not exist',
      '3: or: "skuu" does not exist',
      '4: upsert: "valeu" does not exist',
      '4: upsert: "kee" does not exist',
      '5: eq: "style_groups.skuu" does not exist',
      '6: rpc: "p_only_if_statu" does not exist',
      '7: in: "nam" does not exist',
    ],
  );
});

test("accepts every form that exists", () => {
  assert.deepEqual(
    check([
      'db.from("assets").select("id").eq("is_deleted", false).order("filename");',
      'db.from("admin_config").select("key").eq("value->>status", "completed").or("key.eq.a,and(key.eq.b,updated_at.is.null)");',
      'db.from("admin_config").upsert({ key: "a", value: 1 }, { onConflict: "key" });',
      'db.from("assets").select("id, style_groups!inner(id)").eq("style_groups.sku", "a").order("sku", { referencedTable: "style_groups" });',
      'db.rpc("update_bulk_operation", { p_op_key: "a", p_op_state: {}, p_only_if_status: "x" });',
      'db.from("assets").select("id").eq(text, 1);',
    ]),
    [],
  );
});

test("checks fixed or columns around interpolated values but skips dynamic names", () => {
  assert.deepEqual(check([
    'db.from("style_groups").select("id").or(`latest_file_date.gte.${text},and(latest_file_date.is.null,asset_count.gt.0)`);',
    'db.from("style_groups").select("id").or(`latest_file_dat.gte.${text},and(latest_file_date.is.null,asset_coun.gt.0)`);',
    'db.from("assets").select().or(`${text}_name.eq.${text},id.eq.1`);',
  ]), [
    '2: or: "latest_file_dat" does not exist',
    '2: or: "asset_coun" does not exist',
  ]);
});

test("reports a client without a type, unless the file says why", () => {
  const statement = [
    'loose.from("assets").select("id").eq("id", 1);',
    'loose.from("assets").select("id");',
    'loose.from("assets").select();',
    'loose.from("assets").delete();',
    'loose.rpc("update_bulk_operation");',
    'loose.rpc("update_bulk_operation", { p_op_key: "a" });',
  ];
  assert.deepEqual(check(statement), [
    "1: eq: the database client has no type",
    "2: select: the database client has no type",
    "3: select: the database client has no type",
    "4: delete: the database client has no type",
    "5: rpc: the database client has no type",
    "6: rpc: the database client has no type",
  ]);
  assert.deepEqual(check(statement, { head: "/* db-columns-ok: an example */ " }), []);
});
