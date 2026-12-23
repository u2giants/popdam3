#!/usr/bin/env node
// Delivery leg for the #6194 skipped-licensor alert.
//
// plm.sync_core_property_from_coldlion skips active ColdLion MG06 values whose licensor it
// cannot resolve (it never guesses). The trigger from migration 20261115073715 records each new
// set of such codes as an unacknowledged 'warning' in plm.taxonomy_sync_alert
// (source 'coldlion_core_property_sync'). This script reads those rows (one plain SELECT) and
// prints an issue plan. The workflow opens ONE issue per code set; while an open issue already
// carries the same dedupe marker, nothing new is filed.
//
// The same leg delivers the merch-group sync's safety-limit alert (#7835, source
// 'coldlion_core_merch_group_sync'): values ColdLion no longer lists that were left on.
//
// Public repository: the plan names ColdLion codes only, never licensed source rows.
//
//   node tools/report-coldlion-property-skip-alert.mjs --linked --out plan.json
// Exit: 0 nothing outstanding, 1 alert outstanding (plan written), 2 probe unreadable.
import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { runSql } from "./coldlion-sync-common.mjs";
import { parseResult } from "./check-coldlion-property-scrape-names.mjs";

export const SOURCE_NAME = "coldlion_core_property_sync";
export const ISSUE_TITLE = "ColdLion MG06 values skipped: no licensor found (property sync)";
export const MARKER_PREFIX = "coldlion-property-skip-alert";
export const MERCH_SOURCE_NAME = "coldlion_core_merch_group_sync";
export const MERCH_ISSUE_TITLE = "ColdLion merch-group values held back by a safety limit";

export const ALERT_SQL = `select json_build_object('alerts', (
  select coalesce(json_agg(json_build_object(
           'id', a.id, 'source', a.source_name, 'fired_at', a.fired_at, 'reason', a.reason,
           'codes', a.payload->'codes', 'sync_run_id', a.payload->'sync_run_id')
         order by a.fired_at desc, (a.payload->>'sync_run_id')::bigint desc), '[]')
    from plm.taxonomy_sync_alert a
   where a.source_name in ('${SOURCE_NAME}', '${MERCH_SOURCE_NAME}') and a.acknowledged_at is null)) as result;`;

export function dedupeKey(codes) {
  return crypto.createHash("sha256").update([...codes].sort().join("\n")).digest("hex").slice(0, 16);
}

export function marker(key) {
  return `<!-- ${MARKER_PREFIX}: ${key} -->`;
}

/**
 * Pure. The newest unacknowledged alert is the current state of the skip list: each sync run
 * records its complete skipped set, so the newest open alert names every code still skipped. Older
 * open rows hide nothing; they close through the audited acknowledgement RPC.
 */
export function buildPlan(probe) {
  if (!probe || !Array.isArray(probe.alerts)) {
    return { ok: false, deliver: false, reason: "alert probe unreadable; failing closed" };
  }
  const latest = probe.alerts.find((alert) => alert.source !== MERCH_SOURCE_NAME);
  const held = probe.alerts.find((alert) => alert.source === MERCH_SOURCE_NAME);
  if (!latest && !held) return { ok: true, deliver: false };
  const sorted = (alert) => (Array.isArray(alert?.codes) ? alert.codes.map(String).sort() : []);
  const skipped = sorted(latest);
  const heldCodes = sorted(held);
  if ((latest && skipped.length === 0) || (held && heldCodes.length === 0)) return { ok: false, deliver: false, reason: "alert row has no codes" };
  const codes = [...skipped, ...heldCodes].sort();
  const key = dedupeKey(codes);
  const sections = [];
  if (latest) sections.push(
    `The nightly ColdLion property sync skipped **${skipped.length}** active MG06 value(s) because no licensor owns the code and the app list gives no MG05 parent. They are **not** in the shared property list. Nothing was guessed.`,
    "",
    `Codes: ${skipped.map((c) => `\`${c}\``).join(", ")}`,
    "",
    `Reason: \`unresolved_licensor\`. Alert \`${latest.id}\` in \`plm.taxonomy_sync_alert\` (sync run ${latest.sync_run_id}), fired ${latest.fired_at} (UTC).`,
    "",
    "Human response owner: Albert Hazan. Fix by giving each code its licensor in ColdLion (MG05 parent) or core.property; never guess.",
    "",
  );
  if (held) sections.push(
    `The nightly ColdLion merch-group sync left **${heldCodes.length}** value(s) switched **on** although ColdLion no longer lists them, because a safety limit was passed (over 10% of one division and type, or more than 25 at once).`,
    "",
    `Values (division/type/category/code): ${heldCodes.map((c) => `\`${c}\``).join(", ")}`,
    "",
    `Reason: \`retire_limit\`. Alert \`${held.id}\` in \`plm.taxonomy_sync_alert\`, fired ${held.fired_at} (UTC). Check that ColdLion's list is complete; do not switch values off by hand.`,
    "",
  );
  const body = [marker(key), ...sections, "Close this issue after acknowledging the alert row(s). A changed list files a fresh issue."].join("\n");
  return { ok: true, deliver: true, key, codes, title: latest ? ISSUE_TITLE : MERCH_ISSUE_TITLE, body };
}

/** Pure. Returns the open issue number already carrying this key, or null. */
export function findDuplicate(issues, key) {
  const m = marker(key);
  const hit = (issues ?? []).find((i) => !i.pull_request && typeof i.body === "string" && i.body.includes(m));
  return hit ? hit.number : null;
}

/** Pure. `gh api --paginate` prints one JSON array per page, back to back. */
export function parsePaginated(text) {
  const out = [];
  let rest = String(text ?? "").trim();
  while (rest) {
    // Find the end of the first top-level array by trying successive "]" positions.
    let end = rest.indexOf("]");
    let page;
    for (;;) {
      if (end < 0) throw new Error("unparseable paginated output");
      try { page = JSON.parse(rest.slice(0, end + 1)); break; } catch { end = rest.indexOf("]", end + 1); }
    }
    if (!Array.isArray(page)) throw new Error("paginated page is not an array");
    out.push(...page);
    rest = rest.slice(end + 1).trim();
  }
  return out;
}

function main(argv) {
  const d = argv.indexOf("--find-duplicate");
  if (d >= 0) {
    const plan = JSON.parse(fs.readFileSync(argv[d + 1], "utf8"));
    const n = findDuplicate(parsePaginated(fs.readFileSync(argv[d + 2], "utf8")), plan.key);
    process.stdout.write(n == null ? "" : String(n));
    return 0;
  }
  const linked = argv.includes("--linked");
  const i = argv.indexOf("--out");
  let plan;
  try {
    plan = buildPlan(parseResult(runSql(ALERT_SQL, { linked, readOnly: true })));
  } catch (e) {
    plan = { ok: false, deliver: false, reason: `alert probe failed: ${e.message}` };
  }
  if (i >= 0) fs.writeFileSync(argv[i + 1], JSON.stringify(plan, null, 2));
  if (!plan.ok) { console.error(plan.reason); return 2; }
  if (!plan.deliver) { console.log("No outstanding ColdLion taxonomy alert."); return 0; }
  console.log(`Outstanding: ${plan.codes.length} value(s): ${plan.codes.join(", ")}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
