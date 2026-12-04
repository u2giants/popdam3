#!/usr/bin/env node
// Phase 5 executor for folder shortening (popdam3#963, plan §5.1).
//
// Renames NAS folders on edge1 from the frozen old-to-new.csv, records each
// rename in dam.folder_rename_log, and rewrites PopDAM's stored paths.
// Must run under `op run` with PGPASSWORD (database) and DSM_PW (edge1 `ai`
// account, used only for the snapshot) in the environment.
//
//   node tools/folder-rename/execute.mjs --db prod --match "<old_path prefix>" [--match ...] \
//     --batch-label pilot-desperate --sharesync-checked "who/when" [--dry-run]
//   node tools/folder-rename/execute.mjs --db prod --revert <batch_id> --sharesync-checked "who/when"
//
// Rehearsal (plan §5.2): --db preview --disk-root /volume1/mac/_folder_rename_rehearsal --no-snapshot
// renames a scratch copy of the tree instead of the real share.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const DBS = {
  prod: { host: "aws-1-us-east-1.pooler.supabase.com", user: "postgres.qsllyeztdwjgirsysgai" },
  preview: { host: "aws-0-us-east-1.pooler.supabase.com", user: "postgres.mvpkijzfmfcxhnzqogzs" },
};
const NAS_HOST = "edgesynology1";
const SHARE = "mac";
const CHUNK = 20000;
const DEFAULT_CSV = fileURLToPath(new URL("../../verification/folder-shortening/old-to-new.csv", import.meta.url));
const DEFAULT_LOG_DIR = fileURLToPath(new URL("../../verification/folder-shortening", import.meta.url));

export const LABEL_RE = /^[A-Za-z0-9._-]{1,60}$/;

/** Active statuses from asset_checkouts_one_active_per_asset (supabase/migrations/20260506004845_add_helper_devices_tokens_checkouts.sql). */
export const ACTIVE_CHECKOUT_STATUSES = ["active", "checkin_queued", "uploading", "verifying"];

/** Tables holding paths below the share root (plan step 0.4). Search documents are derived by trigger. */
export const PATH_COLUMNS = [
  { table: "public.assets", col: "relative_path", key: "id" },
  { table: "public.style_groups", col: "folder_path", key: "id" },
  { table: "public.hygiene_findings", col: "relative_path", key: "id" },
  { table: "public.tiff_optimization_queue", col: "relative_path", key: "id" },
  { table: "public.scanner_ai_ignores", col: "relative_path", key: "id" },
  { table: "public.pdf_text_samples", col: "relative_path", key: "id" },
];

export const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export function args(argv) {
  const a = { match: [] };
  const start = argv[0]?.startsWith("--") ? 0 : 2;
  for (let i = start; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, "");
    if (["dry-run", "no-snapshot"].includes(k)) a[k] = true;
    else if (k === "match") a.match.push(argv[++i]);
    else a[k] = argv[++i];
  }
  return a;
}

function csvRows(file) {
  const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/);
  const head = lines.shift().split(",");
  return lines.map((l) => {
    const cells = [];
    let cur = "", inQ = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (inQ) {
        if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === ",") { cells.push(cur); cur = ""; }
      else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(head.map((h, i) => [h, cells[i]]));
  });
}

function splitParentBase(p) {
  const idx = p.lastIndexOf("/");
  if (idx === -1) return ["", p];
  return [p.slice(0, idx), p.slice(idx + 1)];
}

/**
 * Find the non-reverted log row indicating a frozen CSV row was already executed.
 * Evaluates each log row against parent renames that preceded that log entry, so
 * both child-then-parent batches and parent-then-child batches match accurately.
 */
function findLoggedMatch(row, logRows) {
  const [oldParent, oldBase] = splitParentBase(row.old_path);
  const [, newBase] = splitParentBase(row.new_path);
  let parentAtLog = oldParent;
  for (let i = 0; i < logRows.length; i++) {
    const l = logRows[i];
    if (l.reverted_at != null) continue;
    const candOld = parentAtLog ? `${parentAtLog}/${oldBase}` : oldBase;
    const candNew = parentAtLog ? `${parentAtLog}/${newBase}` : newBase;
    if (l.old_path === candOld && l.new_path === candNew) return l;
    if (parentAtLog) {
      parentAtLog = forwardMap(parentAtLog, [l]);
    }
  }
  return null;
}

/**
 * Turn frozen rows into in-place renames, deepest first. Each folder keeps its
 * current parent (parents are renamed later, by their own row), so the new
 * path is the parent as it is on disk when the batch runs plus the new name.
 * `currentOf` maps a frozen old path to where it is now (earlier batches).
 * When `logRows` is provided, rows already present in non-reverted log history
 * are excluded.
 */
export function planSteps(rows, currentOf = (p) => p, logRows = []) {
  return rows
    .filter((r) => !logRows.length || !findLoggedMatch(r, logRows))
    .map((r) => {
      const [oldParent, oldBase] = splitParentBase(r.old_path);
      const [, newBase] = splitParentBase(r.new_path);
      const parentNow = oldParent ? currentOf(oldParent) : "";
      const from = parentNow ? `${parentNow}/${oldBase}` : oldBase;
      const to = parentNow ? `${parentNow}/${newBase}` : newBase;
      return { from, to, rule: r.rule, depth: r.old_path.split("/").length };
    })
    .filter((s) => s.from !== s.to)
    .sort((a, b) => b.depth - a.depth || a.from.localeCompare(b.from));
}

/** Apply logged renames (oldest first) to a path: where is this folder now? */
export function forwardMap(p, logRows) {
  let v = p;
  for (const r of logRows) {
    if (v === r.old_path) v = r.new_path;
    else if (v.startsWith(r.old_path + "/")) v = r.new_path + v.slice(r.old_path.length);
  }
  return v;
}

/** SQL that moves every stored path under `from` to `to`, in chunks. */
export function rewriteSql(from, to) {
  let tag;
  do {
    tag = `$fr_${crypto.randomBytes(4).toString("hex")}$`;
  } while (from.includes(tag) || to.includes(tag));
  if (from.includes(tag) || to.includes(tag)) {
    throw new Error(`dollar tag collision in path: ${tag}`);
  }
  const lenExpr = `char_length(${q(from)})`;
  const out = [];
  for (const { table, col, key } of PATH_COLUMNS) {
    const match = `(${col} = ${q(from)} or left(${col}, ${lenExpr} + 1) = ${q(from + "/")})`;
    out.push(`do ${tag} declare n int; begin loop
  update ${table} set ${col} = ${q(to)} || substr(${col}, ${lenExpr} + 1)
  where ${key} in (select ${key} from ${table} where ${match} limit ${CHUNK});
  get diagnostics n = row_count; exit when n = 0; end loop; end ${tag};`);
  }
  return out.join("\n");
}

function defaultPsql(db, sql) {
  const { host, user } = DBS[db];
  return execFileSync(
    "psql",
    [`host=${host} port=5432 user=${user} dbname=postgres sslmode=require`, "-X", "-At", "-F", "|", "-v", "ON_ERROR_STOP=1"],
    { input: sql, encoding: "utf8", maxBuffer: 1 << 26 },
  ).trim();
}

function defaultSsh(cmd, input) {
  return execFileSync("ssh", [NAS_HOST, cmd], { input, encoding: "utf8", timeout: 60000 }).trim();
}

function prefixCondition(col, prefixes) {
  return prefixes.map((p) => `left(${col}, char_length(${q(p)}) + 1) = ${q(p + "/")}`).join(" or ");
}

function countUnder(psql, db, p) {
  return Number(
    psql(db, `select count(*) from public.assets where is_deleted is not true and left(relative_path, char_length(${q(p)}) + 1) = ${q(p + "/")};`),
  );
}

function fetchCustomerProgram(psql, db, prefixes) {
  if (!prefixes.length) return [];
  const raw = psql(
    db,
    `select customer, program, count(*) from public.assets where is_deleted is not true and (${prefixCondition("relative_path", prefixes)}) group by 1, 2 order by 1, 2;`,
  );
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [customer = "", program = "", count = "0"] = line.split("|");
      return { customer: customer || "(none)", program: program || "(none)", count: Number(count) };
    });
}

function formatCustomerProgram(rows) {
  if (!rows.length) return ["- (none)"];
  return rows.map((r) => `- ${r.customer} / ${r.program}: ${r.count}`);
}

function summarizeCustomerProgramDiff(beforeRows, afterRows) {
  const sumBy = (rows, key) => {
    const m = new Map();
    for (const r of rows) m.set(r[key], (m.get(r[key]) ?? 0) + r.count);
    return m;
  };
  const cBefore = sumBy(beforeRows, "customer");
  const cAfter = sumBy(afterRows, "customer");
  const pBefore = sumBy(beforeRows, "program");
  const pAfter = sumBy(afterRows, "program");

  const customerChanges = [];
  for (const k of new Set([...cBefore.keys(), ...cAfter.keys()])) {
    const b = cBefore.get(k) ?? 0;
    const a = cAfter.get(k) ?? 0;
    if (b !== a) customerChanges.push(`${k}: ${b} → ${a}`);
  }
  const programChanges = [];
  for (const k of new Set([...pBefore.keys(), ...pAfter.keys()])) {
    const b = pBefore.get(k) ?? 0;
    const a = pAfter.get(k) ?? 0;
    if (b !== a) programChanges.push(`${k}: ${b} → ${a}`);
  }
  return { customerChanges, programChanges };
}

function checkShareSyncAndScan(psql, db, a, problems, isDryRun) {
  const scan = JSON.parse(
    psql(
      db,
      `select json_build_object('auto', (select value from admin_config where key='AUTO_SCAN_CONFIG'), 'progress', (select value->>'status' from admin_config where key='SCAN_PROGRESS'));`,
    ),
  );
  if (db === "prod" && scan.auto?.enabled) problems.push("automatic scan is still enabled (AUTO_SCAN_CONFIG)");
  if (db === "prod" && scan.progress === "running") problems.push("a scan is running");

  let shareSyncLine;
  if (a["sharesync-checked"]) {
    shareSyncLine = `ShareSync: verified (${a["sharesync-checked"]})`;
  } else if (db === "prod" && !isDryRun) {
    problems.push('ShareSync idle not verified; pass --sharesync-checked "<who/when>"');
    shareSyncLine = "ShareSync: NOT VERIFIED (missing --sharesync-checked)";
  } else {
    shareSyncLine = `ShareSync: not checked (${db}${isDryRun ? ", dry-run" : ", scratch preview"}; pass --sharesync-checked "<who/when>" on prod)`;
  }

  return {
    scan,
    scanLines: [
      `- AUTO_SCAN_CONFIG: ${JSON.stringify(scan.auto ?? null)}`,
      `- SCAN_PROGRESS: ${JSON.stringify(scan.progress ?? null)}`,
      `- ${shareSyncLine}`,
    ],
  };
}

function parseReturnedTimestamp(dbOut) {
  const line = String(dbOut ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => /^\d{4}-\d{2}-\d{2}/.test(l));
  return line || null;
}

export function snapshot(label, sshFn = defaultSsh, dsmPw = process.env.DSM_PW) {
  if (!LABEL_RE.test(label)) throw new Error(`invalid snapshot label: ${label}`);
  const snapinfo = JSON.stringify({ desc: label, lock: true });
  // DSM API as the `ai` administrator: create a locked snapshot of the share.
  const script = `PW=$(cat); B=http://127.0.0.1:5000/webapi/entry.cgi
SID=$(curl -s "$B" --data-urlencode api=SYNO.API.Auth --data-urlencode version=6 --data-urlencode method=login --data-urlencode account=ai --data-urlencode "passwd=$PW" --data-urlencode session=popdamsnap --data-urlencode format=sid | sed -n 's/.*"sid":"\\([^"]*\\)".*/\\1/p')
[ -z "$SID" ] && { echo LOGIN_FAILED; exit 1; }
curl -s "$B" --data-urlencode api=SYNO.Core.Share.Snapshot --data-urlencode version=1 --data-urlencode method=create --data-urlencode name=${SHARE} --data-urlencode ${shq(`snapinfo=${snapinfo}`)} --data-urlencode _sid=$SID
curl -s "$B" --data-urlencode api=SYNO.API.Auth --data-urlencode version=6 --data-urlencode method=logout --data-urlencode session=popdamsnap --data-urlencode _sid=$SID >/dev/null`;
  const out = sshFn(script, dsmPw);
  if (!/"success":true/.test(out)) throw new Error(`snapshot failed: ${out.slice(0, 200)}`);
  return out.match(/"data":"([^"]+)"/)?.[1] ?? out.trim();
}

function log(lines, s) {
  lines.push(s);
  console.log(s);
}

function resolveRunInput(argvOrCtx, ctxArg) {
  if (Array.isArray(argvOrCtx)) return { argv: argvOrCtx, ctx: ctxArg ?? {} };
  if (argvOrCtx && typeof argvOrCtx === "object") {
    return { argv: argvOrCtx.argv ?? process.argv, ctx: argvOrCtx };
  }
  return { argv: process.argv, ctx: ctxArg ?? {} };
}

export async function run(argvOrCtx = process.argv, ctxArg = {}) {
  const { argv, ctx } = resolveRunInput(argvOrCtx, ctxArg);
  const ssh = ctx.ssh ?? defaultSsh;
  const psql = ctx.psql ?? defaultPsql;
  const now = ctx.now ?? (() => new Date().toISOString());
  const logDir = ctx.logDir ?? DEFAULT_LOG_DIR;
  const snapshotFn = ctx.snapshot ?? ((lbl) => snapshot(lbl, ssh, ctx.dsmPw ?? process.env.DSM_PW));

  const a = args(argv);
  const db = a.db;
  if (!DBS[db]) throw new Error("--db prod|preview required");
  const diskRoot = a["disk-root"] ?? `/volume1/${SHARE}`;
  if (db === "preview" && !a["disk-root"]) throw new Error("preview runs must use a scratch --disk-root");
  const label = a["batch-label"] ?? "batch";
  if (!LABEL_RE.test(label)) {
    throw new Error(`invalid --batch-label (must match ${LABEL_RE.source}): ${label}`);
  }
  const disk = (p) => `${diskRoot}/${p}`;
  const lines = [];

  if (a.revert) {
    return revert(a, db, disk, lines, { ssh, psql, now, logDir, label });
  }

  // Batch rows from the frozen list.
  const csv = a.csv ?? DEFAULT_CSV;
  const rows = csvRows(csv).filter((r) => a.match.some((m) => r.old_path === m || r.old_path.startsWith(m + "/")));
  if (!rows.length) throw new Error("no rows match --match");

  const batchId = crypto.randomUUID();
  let ok = true;
  let logPath = null;

  try {
    const logRows = JSON.parse(
      psql(db, `select coalesce(json_agg(l order by renamed_at, id), '[]') from dam.folder_rename_log l where share = ${q(SHARE)} and reverted_at is null;`) || "[]",
    );
    const skipped = [];
    const pending = [];
    for (const r of rows) {
      const m = findLoggedMatch(r, logRows);
      if (m) skipped.push({ row: r, batchId: m.batch_id, old_path: m.old_path, new_path: m.new_path });
      else pending.push(r);
    }
    const steps = planSteps(pending, (p) => forwardMap(p, logRows));

    log(
      lines,
      `# Folder rename run ${label}\n\n- batch_id: ${batchId}\n- db: ${db}\n- disk root: ${diskRoot}\n- started: ${now()}\n- folders: ${steps.length}\n- skipped: ${skipped.length}\n`,
    );

    if (skipped.length) {
      log(lines, "## Already renamed (skipped)\n");
      for (const s of skipped) {
        log(lines, `- already renamed in batch ${s.batchId}: ${s.old_path} → ${path.basename(s.new_path)}`);
      }
      log(lines, "");
    }

    if (steps.length === 0) {
      log(lines, "nothing to do\n\n- result: nothing to do");
      return { batchId, label, steps: [], skipped, ok: true, nothingToDo: true, get logPath() { return logPath; } };
    }

    // Preconditions (all or nothing).
    const problems = [];
    const { scan, scanLines } = checkShareSyncAndScan(psql, db, a, problems, Boolean(a["dry-run"]));
    const top = [...new Set(steps.map((s) => s.from))];
    const customerSteps = steps.filter((s) => s.rule.split("+").some((rule) =>
      rule === "customer_alias" || rule === "drop_finished_suffix"
    ));
    if (customerSteps.length) {
      const paths = customerSteps.map((s) => `(${q(s.from)}, ${q(s.to)})`).join(", ");
      const drift = psql(db, `select old_path from (values ${paths}) as folders(old_path, new_path)
        where (public.infer_path_attrs(old_path)->>'customer') is distinct from
              (public.infer_path_attrs(new_path)->>'customer');`);
      if (drift) problems.push(`database customer would change for: ${drift}`);
    }
    const statusList = ACTIVE_CHECKOUT_STATUSES.map(q).join(", ");
    const checkouts = psql(
      db,
      `select count(*) from public.asset_checkouts c join public.assets x on x.id = c.asset_id where c.status in (${statusList}) and (${prefixCondition("x.relative_path", top)});`,
    );
    if (Number(checkouts) > 0) problems.push(`${checkouts} active checkout(s) inside the batch`);
    for (const s of steps) {
      const r = ssh(`[ -d ${shq(disk(s.from))} ] && echo src; [ -e ${shq(disk(s.to))} ] && echo dst; true`);
      if (!r.includes("src")) problems.push(`missing on disk: ${s.from}`);
      if (r.includes("dst")) problems.push(`target already exists: ${s.to}`);
    }
    log(
      lines,
      `## Preconditions\n\n${scanLines.join("\n")}\n${
        problems.length
          ? problems.map((p) => `- FAIL ${p}`).join("\n")
          : "- all passed (scan paused and idle, no active checkouts, sources exist, targets free)"
      }\n`,
    );
    if (problems.length) throw new Error("preconditions failed; nothing changed");

    const before = Object.fromEntries(top.map((p) => [p, countUnder(psql, db, p)]));
    const cpBefore = fetchCustomerProgram(psql, db, top);
    log(lines, `## Customer / program (before)\n\n${formatCustomerProgram(cpBefore).join("\n")}\n`);

    if (a["dry-run"]) {
      log(lines, "## Dry run\n\n" + steps.map((s) => `- ${s.from} → ${path.basename(s.to)}`).join("\n"));
      if (scan.auto && scan.auto.enabled === false) {
        log(lines, "\n- reminder: Turn automatic scanning back on (AUTO_SCAN_CONFIG.enabled is false)");
      }
      return { batchId, label, steps, skipped, dryRun: true, ok: true };
    }

    if (!a["no-snapshot"]) {
      const snap = snapshotFn(`pre-folder-rename-${label}-${batchId.slice(0, 8)}`);
      log(lines, `## Snapshot\n\n- locked snapshot of share ${SHARE}: ${snap}\n`);
    }

    log(lines, "## Renames (deepest first)\n");
    for (const s of steps) {
      let r;
      try {
        r = ssh(`[ ! -e ${shq(disk(s.to))} ] && mv -n ${shq(disk(s.from))} ${shq(disk(s.to))} && [ ! -e ${shq(disk(s.from))} ] && [ -d ${shq(disk(s.to))} ] && echo ok`);
      } catch (e) {
        throw new Error(`rename failed for ${s.from}; batch ${batchId} stopped, revert with --revert ${batchId}: ${e.message}`);
      }
      if (r !== "ok") {
        throw new Error(`rename failed for ${s.from}; batch ${batchId} stopped, revert with --revert ${batchId}`);
      }
      let at;
      try {
        const dbOut = psql(db, `begin;
set local statement_timeout = '20min';
insert into dam.folder_rename_log (share, old_path, new_path, renamed_at, batch_id, rule)
values (${q(SHARE)}, ${q(s.from)}, ${q(s.to)}, now(), ${q(batchId)}, ${q(s.rule)})
returning renamed_at;
${rewriteSql(s.from, s.to)}
commit;`);
        at = parseReturnedTimestamp(dbOut) ?? now();
      } catch (e) {
        let rbOut;
        let rbErr;
        try {
          rbOut = ssh(`[ ! -e ${shq(disk(s.from))} ] && mv -n ${shq(disk(s.to))} ${shq(disk(s.from))} && [ ! -e ${shq(disk(s.to))} ] && [ -d ${shq(disk(s.from))} ] && echo ok`);
        } catch (err) {
          rbErr = err;
        }
        if (rbErr || rbOut !== "ok") {
          const rbMsg = rbErr ? rbErr.message : `unexpected output: ${rbOut}`;
          throw new Error(
            `database update failed for ${s.from} (${e.message}); rollback failed (${rbMsg}); folder left at ${s.to} (not logged in DB) — move ${s.to} back to ${s.from} manually before running --revert ${batchId}`,
          );
        }
        throw new Error(`database update failed for ${s.from}; that folder was renamed back. ${e.message}`);
      }
      log(lines, `- ${at} ${s.from} → ${path.basename(s.to)} (${s.rule})`);
    }

    // Postconditions.
    log(lines, "\n## Postconditions\n");
    const finalOf = (p) => forwardMap(p, steps.map((s) => ({ old_path: s.from, new_path: s.to })));
    for (const p of top) {
      const np = finalOf(p);
      const after = countUnder(psql, db, np);
      const left = countUnder(psql, db, p);
      const good = after === before[p] && left === 0;
      ok &&= good;
      log(lines, `- ${good ? "ok" : "FAIL"} ${p}: ${before[p]} assets before, ${after} under new name, ${left} left under old`);
    }

    const finalPrefixes = [...new Set(top.map(finalOf))];
    const cpAfter = fetchCustomerProgram(psql, db, finalPrefixes);
    log(lines, `\n## Customer / program (after)\n\n${formatCustomerProgram(cpAfter).join("\n")}`);
    const { customerChanges, programChanges } = summarizeCustomerProgramDiff(cpBefore, cpAfter);
    if (customerChanges.length) {
      ok = false;
      log(lines, `- FAIL customer changed: ${customerChanges.join("; ")}`);
    } else {
      log(lines, "- ok customer counts unchanged");
    }
    if (programChanges.length) {
      log(lines, `- info program changes: ${programChanges.join("; ")}`);
    } else {
      log(lines, "- info program counts unchanged");
    }

    const sample = psql(
      db,
      `select relative_path from public.assets where is_deleted is not true and (${prefixCondition("relative_path", finalPrefixes)}) order by random() limit 20;`,
    ).split(/\r?\n/).filter(Boolean);
    const missing = sample.filter((p) => ssh(`[ -e ${shq(disk(p))} ] && echo y || echo n`) !== "y");
    ok &&= missing.length === 0;
    log(lines, `- ${missing.length ? "FAIL" : "ok"} ${sample.length} sampled files exist at their new location${missing.length ? `; missing: ${missing.join("; ")}` : ""}`);
    log(lines, `\n- finished: ${now()}\n- result: ${ok ? "OK" : "PROBLEMS — see above"}`);
    if (scan.auto && scan.auto.enabled === false) {
      log(lines, "- reminder: Turn automatic scanning back on (AUTO_SCAN_CONFIG.enabled is false)");
    }
    return { batchId, label, steps, skipped, ok, get logPath() { return logPath; } };
  } catch (err) {
    ok = false;
    log(lines, `\n- finished: ${now()}\n- stopped: ${err.message}`);
    throw err;
  } finally {
    if (!a["dry-run"]) {
      logPath = writeRunLog(label, batchId, lines, logDir);
    }
  }
}

export async function revert(a, db, disk, lines, ctx = {}) {
  const ssh = ctx.ssh ?? defaultSsh;
  const psql = ctx.psql ?? defaultPsql;
  const now = ctx.now ?? (() => new Date().toISOString());
  const logDir = ctx.logDir ?? DEFAULT_LOG_DIR;
  const label = ctx.label ?? a["batch-label"] ?? "batch";
  if (!LABEL_RE.test(label)) {
    throw new Error(`invalid --batch-label (must match ${LABEL_RE.source}): ${label}`);
  }
  const batchId = a.revert;
  if (!batchId) throw new Error("--revert <batch_id> required");

  let ok = true;
  let logPath = null;

  try {
    const rows = JSON.parse(
      psql(db, `select coalesce(json_agg(l order by renamed_at desc, id desc), '[]') from dam.folder_rename_log l where batch_id = ${q(batchId)} and reverted_at is null;`) || "[]",
    );
    log(lines, `# Revert of batch ${batchId}\n\n- db: ${db}\n- started: ${now()}\n- folders: ${rows.length}\n`);

    if (rows.length === 0) {
      log(lines, "nothing to do\n\n- result: nothing to do");
      return { batchId, label, reverted: [], ok: true, nothingToDo: true, get logPath() { return logPath; } };
    }

    // Preconditions (same as forward).
    const problems = [];
    const { scan, scanLines } = checkShareSyncAndScan(psql, db, a, problems, false);

    // For nested batches (e.g. parent renamed after child), translate each row's paths to
    // where they live right now before earlier-in-revert rows move parents back.
    const currentLocations = rows.map((r, i) => {
      const earlierChronological = rows.slice(0, i).reverse();
      return {
        curNew: forwardMap(r.new_path, earlierChronological),
        curOld: forwardMap(r.old_path, earlierChronological),
      };
    });
    const curNewTop = [...new Set(currentLocations.map((loc) => loc.curNew))];
    const statusList = ACTIVE_CHECKOUT_STATUSES.map(q).join(", ");
    const checkouts = psql(
      db,
      `select count(*) from public.asset_checkouts c join public.assets x on x.id = c.asset_id where c.status in (${statusList}) and (${prefixCondition("x.relative_path", curNewTop)});`,
    );
    if (Number(checkouts) > 0) problems.push(`${checkouts} active checkout(s) inside the revert batch`);

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const { curNew, curOld } = currentLocations[i];
      const checkCmd = r.old_path !== curOld
        ? `[ -d ${shq(disk(curNew))} ] && echo src; ([ -e ${shq(disk(curOld))} ] || [ -e ${shq(disk(r.old_path))} ]) && echo dst; true`
        : `[ -d ${shq(disk(curNew))} ] && echo src; [ -e ${shq(disk(curOld))} ] && echo dst; true`;
      const res = ssh(checkCmd);
      if (!res.includes("src")) problems.push(`missing on disk: ${curNew}`);
      if (res.includes("dst")) problems.push(`target already exists: ${r.old_path}`);
    }

    log(
      lines,
      `## Preconditions\n\n${scanLines.join("\n")}\n${
        problems.length
          ? problems.map((p) => `- FAIL ${p}`).join("\n")
          : "- all passed (scan paused and idle, no active checkouts, sources exist, targets free)"
      }\n`,
    );
    if (problems.length) throw new Error("revert preconditions failed; nothing changed");

    const cpBefore = fetchCustomerProgram(psql, db, curNewTop);
    log(lines, `## Customer / program (before)\n\n${formatCustomerProgram(cpBefore).join("\n")}\n`);

    log(lines, "## Reverts\n");
    for (const r of rows) {
      let mvOut;
      try {
        mvOut = ssh(
          `[ ! -e ${shq(disk(r.old_path))} ] && mv -n ${shq(disk(r.new_path))} ${shq(disk(r.old_path))} && [ ! -e ${shq(disk(r.new_path))} ] && [ -d ${shq(disk(r.old_path))} ] && echo ok`,
        );
      } catch (e) {
        throw new Error(`revert rename failed for ${r.new_path}: ${e.message}`);
      }
      if (mvOut !== "ok") throw new Error(`revert rename failed for ${r.new_path}`);

      try {
        psql(db, `begin;
set local statement_timeout = '20min';
${rewriteSql(r.new_path, r.old_path)}
update dam.folder_rename_log set reverted_at = now() where id = ${Number(r.id)};
commit;`);
      } catch (e) {
        let rbOut;
        let rbErr;
        try {
          rbOut = ssh(
            `[ ! -e ${shq(disk(r.new_path))} ] && mv -n ${shq(disk(r.old_path))} ${shq(disk(r.new_path))} && [ ! -e ${shq(disk(r.old_path))} ] && [ -d ${shq(disk(r.new_path))} ] && echo ok`,
          );
        } catch (err) {
          rbErr = err;
        }
        if (rbErr || rbOut !== "ok") {
          const rbMsg = rbErr ? rbErr.message : `unexpected output: ${rbOut}`;
          throw new Error(
            `revert database update failed for ${r.new_path} (${e.message}); rollback failed (${rbMsg}); folder left at ${r.old_path}`,
          );
        }
        throw new Error(`revert database update failed for ${r.new_path}; that folder was moved back. ${e.message}`);
      }
      log(lines, `- ${r.new_path} → ${path.basename(r.old_path)}`);
    }

    const oldTop = [...new Set(rows.map((r) => r.old_path))];
    const cpAfter = fetchCustomerProgram(psql, db, oldTop);
    log(lines, `\n## Customer / program (after)\n\n${formatCustomerProgram(cpAfter).join("\n")}`);
    const { customerChanges, programChanges } = summarizeCustomerProgramDiff(cpBefore, cpAfter);
    if (customerChanges.length) {
      ok = false;
      log(lines, `- FAIL customer changed: ${customerChanges.join("; ")}`);
    } else {
      log(lines, "- ok customer counts unchanged");
    }
    if (programChanges.length) {
      log(lines, `- info program changes: ${programChanges.join("; ")}`);
    } else {
      log(lines, "- info program counts unchanged");
    }

    log(lines, `\n- finished: ${now()}\n- result: ${ok ? "OK" : "PROBLEMS — see above"}`);
    if (scan.auto && scan.auto.enabled === false) {
      log(lines, "- reminder: Turn automatic scanning back on (AUTO_SCAN_CONFIG.enabled is false)");
    }
    return { batchId, label, reverted: rows, ok, get logPath() { return logPath; } };
  } catch (err) {
    ok = false;
    log(lines, `\n- finished: ${now()}\n- stopped: ${err.message}`);
    throw err;
  } finally {
    const safeBatch = String(batchId).replace(/[^A-Za-z0-9_-]/g, "_");
    logPath = writeRunLog(`revert-${label}`, safeBatch, lines, logDir);
  }
}

function writeRunLog(label, batchId, lines, logDir = DEFAULT_LOG_DIR) {
  fs.mkdirSync(logDir, { recursive: true });
  const out = path.join(logDir, `run-${label}-${batchId.slice(0, 8)}.md`);
  fs.writeFileSync(out, lines.join("\n") + "\n");
  console.log(`run log: ${out}`);
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href && process.argv.length > 2) {
  run()
    .then((res) => {
      if (res && res.ok === false) process.exitCode = 1;
    })
    .catch((e) => {
      console.error(`STOPPED: ${e.message}`);
      process.exit(1);
    });
}
