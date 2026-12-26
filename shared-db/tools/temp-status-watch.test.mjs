// Guards for the permanent licensor and property status history (popcre/shared-db#8412), which
// replaced the temporary temp_status_watch schema of August 2026.
//
// Behaviour (a change is recorded, a failure never stops a save, the table is closed) is proved
// against a real database by supabase/tests/licensing_status_history_contracts.sql. These static
// checks catch a LATER migration quietly undoing it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDir = path.join(repoRoot, "supabase", "migrations");
const read = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const code = (sql) => sql.split("\n").filter((line) => !line.trimStart().startsWith("--")).join("\n");

const HISTORY = "20261226180100_licensing_status_history.sql";
const REMOVAL = "20261226200000_remove_temp_status_watch.sql";
const history = code(read(path.join(migrationsDir, HISTORY)));
const removal = code(read(path.join(migrationsDir, REMOVAL)));
const later = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql") && f > REMOVAL)
  .map((f) => [f, code(read(path.join(migrationsDir, f)))]);

test("the temporary schema is dropped without cascade, after the history exists", () => {
  assert.ok(HISTORY < REMOVAL);
  assert.match(removal, /drop schema if exists temp_status_watch restrict;/);
  assert.doesNotMatch(removal, /\bcascade\b/i);
  assert.ok(
    removal.indexOf("$proof$;") < removal.indexOf("drop trigger"),
    "the copied rows must be proved before the first drop",
  );
});

test("every trigger the temporary watch put on the core tables is dropped", () => {
  for (const table of ["licensor", "property"]) {
    for (const suffix of ["change_log", "change_log_upd", "truncate_log"]) {
      assert.ok(
        removal.includes(`drop trigger if exists ${table}_status_${suffix} on core.${table};`),
        `${table}_status_${suffix} would block the drop of its function`,
      );
    }
  }
});

test("both tables record insert, delete, status update and truncate, in every mode", () => {
  for (const table of ["core.licensor", "core.property"]) {
    assert.ok(history.includes(`after insert or delete on ${table}`));
    assert.ok(history.includes(`after update on ${table}\n  for each row when (old.status is distinct from new.status)`));
    assert.ok(history.includes(`after truncate on ${table}`));
    for (const t of ["row", "update", "truncate"]) {
      assert.ok(history.includes(`alter table ${table} enable always trigger status_history_${t};`));
    }
  }
});

test("a claimed sign-in is trusted only from the API login", () => {
  assert.match(history, /session_user <> 'authenticator' and v_uid is not null then 'claimed_jwt_on_admin_connection'/);
  assert.doesNotMatch(history, /when current_user/, "current_user is always the function owner here");
});

test("no later migration brings the watch back, drops the history or stops the recording", () => {
  for (const [file, sql] of later) {
    assert.doesNotMatch(sql, /create schema[^;]*temp_status_watch/i, `${file} recreates temp_status_watch`);
    assert.doesNotMatch(sql, /drop table[^;]*licensing_status_history/i, `${file} drops the permanent history`);
    assert.doesNotMatch(sql, /(drop|disable) trigger[^;]*status_history_/i, `${file} stops recording status changes`);
  }
});
