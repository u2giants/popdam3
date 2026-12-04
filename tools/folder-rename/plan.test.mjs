// Run: node --test tools/folder-rename/plan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { planRenames, mapFile, proposeName, looksLikeSku, tidy } from "./plan.mjs";

const rules = JSON.parse(fs.readFileSync(new URL("./rules.json", import.meta.url), "utf8"));
const R = rules.root;
const CA = `${R}/In Development/Customer Adopted`;

function plan(dirs, opts) {
  return planRenames([R, `${R}/In Development`, CA, ...dirs], rules, opts);
}
const newOf = (res, p) => res.map.get(p);

test("stage abbreviations from D6", () => {
  const res = plan([]);
  assert.equal(newOf(res, CA), `${R}/In Dev/Cust Adopted`);
});

test("customer alias and stripping the customer name from descendants", () => {
  const res = plan([`${CA}/Desperate Signs`, `${CA}/Desperate Signs/Shane Desperate Signs SS24`, `${CA}/Ross`, `${CA}/Ross/2026`, `${CA}/Ross/2026/Ross Wall 2026`]);
  assert.equal(newOf(res, `${CA}/Desperate Signs`), `${R}/In Dev/Cust Adopted/Desperate`);
  assert.equal(newOf(res, `${CA}/Desperate Signs/Shane Desperate Signs SS24`), `${R}/In Dev/Cust Adopted/Desperate/SS24`);
  assert.equal(newOf(res, `${CA}/Ross/2026/Ross Wall 2026`), `${R}/In Dev/Cust Adopted/Ross/2026/Wall`);
});

test("repeated year is stripped only when the rule is on", () => {
  const dirs = [`${CA}/Ross`, `${CA}/Ross/2026`, `${CA}/Ross/2026/Ross Wall 2026`];
  assert.equal(rules.strip_year_under_year_folder.enabled, true);
  assert.equal(newOf(plan(dirs, { stripYear: false }), dirs[2]), `${R}/In Dev/Cust Adopted/Ross/2026/Wall 2026`);
  assert.equal(newOf(plan(dirs, { stripYear: true }), dirs[2]), `${R}/In Dev/Cust Adopted/Ross/2026/Wall`);
});

test("bucket folders and SKU folders keep the customer name", () => {
  assert.ok(looksLikeSku("VSZ24FRFN01"));
  assert.ok(!looksLikeSku("Wall 2026"));
  const res = plan([`${CA}/Ross`, `${CA}/Ross/_Ross bucket`, `${CA}/Ross/MQC24ROSS01`]);
  assert.equal(res.renames.filter((r) => r.old_path.includes("_Ross bucket") || r.old_path.includes("MQC24ROSS01")).length, 0);
});

test("_FINISHED customer folders drop the repeated suffix and strip below", () => {
  const res = plan([`${CA}/_FINISHED`, `${CA}/_FINISHED/Ross_finished`, `${CA}/_FINISHED/Ross_finished/Ross_Wall Refresh_FH22`]);
  assert.equal(newOf(res, `${CA}/_FINISHED/Ross_finished/Ross_Wall Refresh_FH22`), `${R}/In Dev/Cust Adopted/_FINISHED/Ross/Wall Refresh_FH22`);
});

test("name that would become empty is flagged and kept", () => {
  const res = plan([`${CA}/Ross`, `${CA}/Ross/Ross`]);
  assert.equal(newOf(res, `${CA}/Ross/Ross`), `${R}/In Dev/Cust Adopted/Ross/Ross`);
  assert.equal(res.attention[0].kind, "would_be_empty");
});

test("fragment under 3 characters is flagged and kept", () => {
  const res = plan([`${CA}/Ross`, `${CA}/Ross/Ross Q4`]);
  assert.equal(newOf(res, `${CA}/Ross/Ross Q4`), `${CA.replace("In Development/Customer Adopted", "In Dev/Cust Adopted")}/Ross/Ross Q4`);
  assert.equal(res.attention[0].kind, "fragment_under_3");
});

test("collisions are never merged", () => {
  const res = plan([`${CA}/Ross`, `${CA}/Ross/Ross Wall`, `${CA}/Ross/Wall`]);
  assert.equal(newOf(res, `${CA}/Ross/Ross Wall`), `${R}/In Dev/Cust Adopted/Ross/Ross Wall`);
  assert.deepEqual(res.attention.map((a) => a.kind), ["collision"]);
});

test("case-only result is flagged and kept", () => {
  const r2 = { ...rules, phrase_abbreviations: [["wall", "WALL"]] };
  const res = planRenames([R, `${R}/Product Ideas`, `${R}/Product Ideas/wall`], r2);
  assert.equal(res.renames.length, 0);
  assert.equal(res.attention[0].kind, "case_only");
});

test("licensor vault folder keeps number and first three words", () => {
  const p = proposeName("3040881-nightmare-before-christmas-holiday-style-guide", ["Product Ideas", "x"], rules);
  assert.equal(p.name, "3040881-nightmare-before-christmas");
});

test("deep working-folder rules", () => {
  assert.equal(proposeName("_preliminary files", ["Product Ideas"], rules).name, "_prelim");
  assert.equal(proposeName("professional photos", ["Concept Approved Designs"], rules).name, "Pro Photos");
});

test("tidy trims dangling separators", () => {
  assert.equal(tidy("- Shrek"), "Shrek");
  assert.equal(tidy("_Wall Refresh_FH22"), "Wall Refresh_FH22");
});

test("deterministic and idempotent", () => {
  const dirs = [`${CA}/Ross`, `${CA}/Ross/2026`, `${CA}/Ross/2026/Ross Wall 2026`, `${CA}/_FINISHED`, `${CA}/_FINISHED/Ross_finished`, `${CA}/_FINISHED/Ross_finished/Ross_Q1 Q2 Dev_SS24_NEEDS REVISIONS`, `${CA}/_FINISHED/Ross_finished/Ross_Q1 Q2 Dev_SS24_NEEDS REVISIONS/_preliminary files`];
  const a = plan(dirs);
  assert.deepEqual(plan([...dirs].reverse()).renames, a.renames);
  const all = [R, `${R}/In Development`, CA, ...dirs].map((d) => a.map.get(d) ?? d);
  assert.equal(planRenames(all, rules).renames.length, 0);
  assert.equal(planRenames(all, rules, { stripYear: false }).renames.length, 0);
});

test("files follow their folder; file names never change", () => {
  const a = plan([`${CA}/Ross`]);
  assert.equal(mapFile(`${CA}/Ross/My File.psd`, a.map), `${R}/In Dev/Cust Adopted/Ross/My File.psd`);
});

test("customer alias ignores case and punctuation in _FINISHED", () => {
  const r2 = { ...rules, customer_aliases: { HomeGoods: "HGoods" } };
  const res = planRenames([R, `${R}/In Development`, CA, `${CA}/_FINISHED`, `${CA}/_FINISHED/Homegoods_finished`, `${CA}/HomeGoods`], r2);
  assert.equal(res.map.get(`${CA}/_FINISHED/Homegoods_finished`), `${R}/In Dev/Cust Adopted/_FINISHED/HGoods`);
  assert.equal(res.map.get(`${CA}/HomeGoods`), `${R}/In Dev/Cust Adopted/HGoods`);
});

test("owner-chosen customer alias may be shorter than 3 characters", async () => {
  const { aliasFor } = await import("./plan.mjs");
  assert.equal(aliasFor("Variety Wholesalers", { customer_aliases: { "Variety Wholesalers": "VW" } }), "VW");
});

test("full customer names inside folder names become the short name", async () => {
  const { replaceCustomerNames } = await import("../../supabase/functions/_shared/folder-rules/core.mjs");
  assert.equal(replaceCustomerNames("Box Lunch_WICKED_FH24", rules), "BoxLunch_WICKED_FH24");
  assert.equal(replaceCustomerNames("and Hobby Lobby_SEGA", rules), "and Hobby_Lobby_SEGA");
  assert.equal(replaceCustomerNames("Box Lunch 2026", rules), "BoxLunch 2026");
});

test("year shown by any higher folder is dropped; dates kept", async () => {
  const { proposeName } = await import("../../supabase/functions/_shared/folder-rules/core.mjs");
  const base = ["In Development", "Customer Adopted", "Burlington", "2026"];
  assert.equal(proposeName("Spruce Storage FH2026", base, rules).name, "Spruce Storage FH");
  assert.equal(proposeName("Photos 12.18.2026", base, rules).name, "Photos 12.18.2026");
  const deep = ["In Development", "Customer Adopted", "Walmart", "Hard Storage 2025", "_working"];
  assert.equal(proposeName("Seasonal Storage 2025", deep, rules).name, "Seasonal Storage");
});

test("brackets tidy collapses inner spaces before dropping empty brackets", () => {
  assert.equal(tidy("Group 27 (Feb )"), "Group 27 (Feb)");
  assert.equal(tidy("Group 27 ( Feb )"), "Group 27 (Feb)");
  assert.equal(tidy("Group 27 [ Feb ]"), "Group 27 [Feb]");
  assert.equal(tidy("Group 27 (  ) [ ]"), "Group 27");
  const res = plan([
    `${CA}/Hobby Lobby`,
    `${CA}/Hobby Lobby/2026`,
    `${CA}/Hobby Lobby/2026/Hobby Lobby Group 27 (Feb 2026)`,
    `${CA}/Hobby Lobby/2026/Hobby Lobby Group 28 [Feb 2026]`,
    `${CA}/Hobby Lobby/2026/Hobby Lobby Group 29 (2026)`,
  ]);
  assert.equal(newOf(res, `${CA}/Hobby Lobby/2026/Hobby Lobby Group 27 (Feb 2026)`), `${R}/In Dev/Cust Adopted/Hobby_Lobby/2026/Group 27 (Feb)`);
  assert.equal(newOf(res, `${CA}/Hobby Lobby/2026/Hobby Lobby Group 28 [Feb 2026]`), `${R}/In Dev/Cust Adopted/Hobby_Lobby/2026/Group 28 [Feb]`);
  assert.equal(newOf(res, `${CA}/Hobby Lobby/2026/Hobby Lobby Group 29 (2026)`), `${R}/In Dev/Cust Adopted/Hobby_Lobby/2026/Group 29`);
});

test("spaced year ranges are kept intact while standalone years still strip", () => {
  const res = plan([
    `${CA}/Ross`,
    `${CA}/Ross/2026`,
    `${CA}/Ross/2026/Ross Wall 2026 - 2027`,
    `${CA}/Ross/2026/Ross Wall 2026 – 2027`,
    `${CA}/Ross/2026/Ross Wall 2026 TO 2027`,
    `${CA}/Ross/2026/2026 Ross Storage 2026 - 2027`,
  ]);
  for (const suffix of [", Spring", ".merged"]) {
    const folder = `${CA}/Ross/2026/Ross Wall 2026 - 2027${suffix}`;
    const result = plan([`${CA}/Ross`, `${CA}/Ross/2026`, folder]);
    assert.equal(newOf(result, folder), `${R}/In Dev/Cust Adopted/Ross/2026/Wall 2026 - 2027${suffix}`);
  }
  assert.equal(newOf(res, `${CA}/Ross/2026/Ross Wall 2026 - 2027`), `${R}/In Dev/Cust Adopted/Ross/2026/Wall 2026 - 2027`);
  assert.equal(newOf(res, `${CA}/Ross/2026/Ross Wall 2026 – 2027`), `${R}/In Dev/Cust Adopted/Ross/2026/Wall 2026 – 2027`);
  assert.equal(newOf(res, `${CA}/Ross/2026/Ross Wall 2026 TO 2027`), `${R}/In Dev/Cust Adopted/Ross/2026/Wall 2026 TO 2027`);
  assert.equal(newOf(res, `${CA}/Ross/2026/2026 Ross Storage 2026 - 2027`), `${R}/In Dev/Cust Adopted/Ross/2026/Storage 2026 - 2027`);
});

test("no space before dot suffix after stripping", () => {
  assert.equal(tidy("x .merged"), "x.merged");
  assert.equal(tidy("x ."), "x .");
  const res = plan([`${CA}/Ross`, `${CA}/Ross/Ross x .merged`]);
  assert.equal(newOf(res, `${CA}/Ross/Ross x .merged`), `${R}/In Dev/Cust Adopted/Ross/x.merged`);
});

test("punctuated customer names strip cleanly from children without bogus case_only", () => {
  const res = plan([
    `${CA}/Ollies`,
    `${CA}/Ollies/Ollies Fall Wall`,
    `${CA}/Popshelf`,
    `${CA}/Popshelf/Popshelf Wall Art`,
    `${CA}/_FINISHED`,
    `${CA}/_FINISHED/Ollie's_finished`,
    `${CA}/_FINISHED/Ollie's_finished/Ollies Nick Clocks SS24`,
    `${CA}/_FINISHED/POP Shelf_finished`,
    `${CA}/_FINISHED/POP Shelf_finished/Popshelf Wall Decor`,
    `${CA}/Hobby Lobby`,
    `${CA}/Hobby Lobby/HobbyLobby Wall Art`,
    `${CA}/Hobby Lobby/Hobby_Lobby Wall Decor`,
  ]);
  assert.equal(res.attention.length, 0);
  assert.equal(newOf(res, `${CA}/Ollies`), `${R}/In Dev/Cust Adopted/Ollies`);
  assert.equal(newOf(res, `${CA}/Ollies/Ollies Fall Wall`), `${R}/In Dev/Cust Adopted/Ollies/Fall Wall`);
  assert.equal(newOf(res, `${CA}/Popshelf`), `${R}/In Dev/Cust Adopted/Popshelf`);
  assert.equal(newOf(res, `${CA}/Popshelf/Popshelf Wall Art`), `${R}/In Dev/Cust Adopted/Popshelf/Wall Art`);
  assert.equal(newOf(res, `${CA}/_FINISHED/Ollie's_finished`), `${R}/In Dev/Cust Adopted/_FINISHED/Ollies`);
  assert.equal(newOf(res, `${CA}/_FINISHED/Ollie's_finished/Ollies Nick Clocks SS24`), `${R}/In Dev/Cust Adopted/_FINISHED/Ollies/Nick Clocks SS24`);
  assert.equal(newOf(res, `${CA}/_FINISHED/POP Shelf_finished`), `${R}/In Dev/Cust Adopted/_FINISHED/Popshelf`);
  assert.equal(newOf(res, `${CA}/_FINISHED/POP Shelf_finished/Popshelf Wall Decor`), `${R}/In Dev/Cust Adopted/_FINISHED/Popshelf/Wall Decor`);
  assert.equal(newOf(res, `${CA}/Hobby Lobby/HobbyLobby Wall Art`), `${R}/In Dev/Cust Adopted/Hobby_Lobby/Wall Art`);
  assert.equal(newOf(res, `${CA}/Hobby Lobby/Hobby_Lobby Wall Decor`), `${R}/In Dev/Cust Adopted/Hobby_Lobby/Wall Decor`);
});

test("short owner names Variety Wholesalers and VW_finished become VW via planRenames", () => {
  const short = plan([`${CA}/_FINISHED`, `${CA}/_FINISHED/VW_finished`]);
  assert.equal(newOf(short, `${CA}/_FINISHED/VW_finished`), `${R}/In Dev/Cust Adopted/_FINISHED/VW`);
  assert.deepEqual(short.attention, []);
  const res = plan([
    `${CA}/Variety Wholesalers`,
    `${CA}/_FINISHED`,
    `${CA}/_FINISHED/Variety Wholesalers_finished`,
  ]);
  assert.equal(res.attention.length, 0);
  assert.equal(newOf(res, `${CA}/Variety Wholesalers`), `${R}/In Dev/Cust Adopted/VW`);
  assert.equal(newOf(res, `${CA}/_FINISHED/Variety Wholesalers_finished`), `${R}/In Dev/Cust Adopted/_FINISHED/VW`);
  const fin = res.renames.find((r) => r.old_path.endsWith("/Variety Wholesalers_finished"));
  assert.equal(fin.rule, "customer_alias+drop_finished_suffix");
});

test("rescue keeps short customer alias in name when stripping leaves under 3 chars", () => {
  const res = plan([
    `${CA}/Dollar Tree`,
    `${CA}/Dollar Tree/2027`,
    `${CA}/Dollar Tree/2027/Dollar Tree SS 2027`,
  ]);
  assert.equal(res.attention.length, 0);
  assert.equal(newOf(res, `${CA}/Dollar Tree/2027/Dollar Tree SS 2027`), `${R}/In Dev/Cust Adopted/Dollar_Tree/2027/Dollar_Tree SS 2027`);
  const row = res.renames.find((r) => r.old_path.endsWith("/Dollar Tree SS 2027"));
  assert.equal(row.rule, "customer_alias_in_name");
});

test("Concept Approved Designs renames to Concept_Approved via planRenames", () => {
  const res = planRenames([R, `${R}/Concept Approved Designs`], rules);
  assert.equal(res.attention.length, 0);
  assert.equal(res.map.get(`${R}/Concept Approved Designs`), `${R}/Concept_Approved`);
  assert.equal(res.renames[0].rule, "stage_abbreviation");
});

test("idempotent on full regenerated old-to-new.csv output", () => {
  const csvPath = new URL("../../verification/folder-shortening/old-to-new.csv", import.meta.url);
  const lines = fs.readFileSync(csvPath, "utf8").trim().split(/\r?\n/);
  const head = lines.shift().split(",");
  const newPathIdx = head.indexOf("new_path");
  const dirs = new Set([R]);
  for (const line of lines) {
    const cells = [];
    let cur = "", inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ",") { cells.push(cur); cur = ""; }
      else cur += ch;
    }
    cells.push(cur);
    const p = cells[newPathIdx];
    const parts = p.split("/");
    for (let k = R.split("/").length + 1; k <= parts.length; k++) {
      dirs.add(parts.slice(0, k).join("/"));
    }
  }
  const res = planRenames([...dirs], rules);
  assert.equal(res.renames.length, 0);
});
