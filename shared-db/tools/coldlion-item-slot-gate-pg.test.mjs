// Behavioural test of the merch-group slot load (#8158) against an isolated PostgreSQL 17
// (the tools-offline-tests docker step sets COLDLION_WRITER_TEST_CONTAINER). A slot row is
// written only when its code, known description or hash changed. xmin tells which transaction
// last wrote a row, so an unchanged xmin proves the row was not rewritten. For a local run,
// set COLDLION_WRITER_TEST_DSN to an empty scratch cluster instead of the container.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { buildMasterLoadSql } from "./coldlion-landing/lib/load-masters.mjs";
import { projectItemSlots } from "./coldlion-landing/lib/project-masters.mjs";

const container = process.env.COLDLION_WRITER_TEST_CONTAINER;
const dsn = process.env.COLDLION_WRITER_TEST_DSN;
const skip = !container && !dsn;
const DB = "coldlion_slot_test";

function psql(sql, db = DB) {
  const args = ["-X", "-d", dsn ? `${dsn}/${db}` : db, "-v", "ON_ERROR_STOP=1", "-qAt", "-F", "|"];
  const r = container
    ? spawnSync("docker", ["exec", "-i", container, "psql", "-U", "postgres", ...args], { input: sql, encoding: "utf8" })
    : spawnSync("psql", args, { input: sql, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
  return r.stdout.replaceAll("\r", "").trim();
}

const SCHEMA = `
create schema coldlion; create schema extensions; create extension pgcrypto schema extensions;
create table coldlion.change_log (table_name text, natural_key jsonb, change_kind text, previous_source_hash text,
  new_source_hash text, previous_raw jsonb, new_raw jsonb, run_id uuid, changed_at timestamptz default now());
create table coldlion.item_merch_group (id uuid primary key default gen_random_uuid(), company_code text not null,
  division_code text not null, item_no text not null, item_pkey text, slot_no smallint not null, mg_code text not null, mg_desc text,
  run_id uuid not null, fetched_at timestamptz not null, source_hash text not null, first_seen_at timestamptz not null, last_seen_at timestamptz not null,
  constraint item_merch_group_slot_identity unique nulls not distinct (company_code, division_code, item_no, item_pkey, slot_no));`;

const run = (n) => `${n}1111111-1111-4111-8111-111111111111`;
const day = (n) => `2026-12-0${n}T00:00:00.000Z`;

// `items` maps item number to its slots, each [slot, code, description].
function load(n, items) {
  const source = Object.entries(items).map(([itemNo, slots]) => {
    const row = { companyCode: "SYN", divisionCode: "SD001", itemNo };
    for (const [slot, code, desc] of slots) { const nn = String(slot).padStart(2, "0"); row[`merchGroup${nn}`] = code; row[`merchGroup${nn}Desc`] = desc; }
    return row;
  });
  psql(buildMasterLoadSql({
    loads: [],
    itemSlots: projectItemSlots(source, { runId: run(n), fetchedAt: day(n) }),
    affectedItemGrains: Object.keys(items).map((item_no) => ({ company_code: "SYN", division_code: "SD001", item_no, item_pkey: null, run_id: run(n) })),
  }));
}

const state = () => Object.fromEntries(psql("select item_no || '/' || slot_no, xmin, mg_code, coalesce(mg_desc,'-'), left(run_id::text,1) from coldlion.item_merch_group order by 1")
  .split("\n").map((line) => { const [key, xmin, code, desc, r] = line.split("|"); return [key, { xmin, code, desc, run: r }]; }));
const written = (before, after) => Object.keys(after).filter((key) => before[key]?.xmin !== after[key].xmin);
const logged = () => Number(psql("select count(*) from coldlion.change_log"));

const BASE = { A: [[1, "AA", "Label A"], [2, "BB", null]], B: [[1, "AA", "Label A"], [5, "DY", "Disney"]] };

test.before(() => {
  if (skip) return;
  psql(`drop database if exists ${DB}`, "postgres");
  psql(`create database ${DB}`, "postgres");
  psql(SCHEMA);
  load(1, BASE);
  // Before the reader migration, even unchanged slots must stay fresh.
  load(2, BASE);
  assert.equal(psql("select count(*) from coldlion.item_merch_group where last_seen_at = '" + day(2) + "'"), "4");
  psql("comment on column coldlion.item_merch_group.last_seen_at is 'Not proof of presence (#8158): parent dates'");
});

test("identical snapshot writes no merch group rows", { skip }, () => {
  const before = state(), log = logged();
  load(3, BASE);
  assert.deepEqual(written(before, state()), []);
  assert.equal(logged(), log);
});

test("changed code updates exactly one row", { skip }, () => {
  const before = state(), log = logged();
  load(3, { ...BASE, B: [[1, "ZZ", "Label A"], [5, "DY", "Disney"]] });
  const after = state();
  assert.deepEqual(written(before, after), ["B/1"]);
  assert.deepEqual([after["B/1"].code, after["B/1"].run], ["ZZ", "3"]);
  assert.equal(logged(), log + 1);
  load(3, { ...BASE, B: [[1, "ZZ", "Label A"], [5, "DY", "Disney"]] });
  assert.deepEqual(written(after, state()), []);
  load(4, BASE);
});

test("an empty description never erases text and writes nothing; a new or changed one is saved", { skip }, () => {
  const before = state();
  load(5, { A: [[1, "AA", null], [2, "BB", null]], B: [[1, "AA", ""], [5, "DY", "Disney"]] });
  let after = state();
  assert.deepEqual(written(before, after), []);
  assert.equal(after["A/1"].desc, "Label A");
  load(6, { A: [[1, "AA", "Label A2"], [2, "BB", "Label B"]], B: BASE.B });
  const last = state();
  assert.deepEqual(written(after, last), ["A/1", "A/2"]);
  assert.deepEqual([last["A/1"].desc, last["A/2"].desc], ["Label A2", "Label B"]);
});

test("a cleared slot is removed, a new one added, and an item missing from the snapshot is left alone", { skip }, () => {
  const before = state();
  load(7, { A: [[1, "AA", "Label A2"], [3, "CC", null]] });
  const after = state();
  assert.deepEqual(Object.keys(after), ["A/1", "A/3", "B/1", "B/5"]);
  assert.deepEqual(written(before, after), ["A/3"]);
});
