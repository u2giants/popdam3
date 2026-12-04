// Run: node --test tools/folder-rename/execute.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  planSteps,
  forwardMap,
  rewriteSql,
  run,
  snapshot,
  PATH_COLUMNS,
  ACTIVE_CHECKOUT_STATUSES,
} from "./execute.mjs";

const R = "Decor/X/In Development/Customer Adopted";
const rows = [
  { old_path: `${R}/Desperate Signs`, new_path: "Decor/X/In Dev/Cust Adopted/Desperate", rule: "customer_alias" },
  { old_path: `${R}/Desperate Signs/Shane Desperate Signs SS24`, new_path: "Decor/X/In Dev/Cust Adopted/Desperate/SS24", rule: "strip_customer" },
];

// ── Pure unit tests (original 4) ──────────────────────────────────────────────

test("renames in place, deepest first, keeping the current parent", () => {
  const s = planSteps(rows);
  assert.deepEqual(s.map((x) => [x.from, x.to]), [
    [`${R}/Desperate Signs/Shane Desperate Signs SS24`, `${R}/Desperate Signs/SS24`],
    [`${R}/Desperate Signs`, `${R}/Desperate`],
  ]);
});

test("forwardMap follows renames in the order they happened", () => {
  const s = planSteps(rows).map((x) => ({ old_path: x.from, new_path: x.to }));
  assert.equal(forwardMap(`${R}/Desperate Signs/Shane Desperate Signs SS24/a.ai`, s), `${R}/Desperate/SS24/a.ai`);
  assert.equal(forwardMap(`${R}/Desperate Signs Other`, s), `${R}/Desperate Signs Other`);
});

test("a later batch uses where the parent is now", () => {
  const log = [{ old_path: `${R}/Desperate Signs`, new_path: `${R}/Desperate` }];
  const s = planSteps([rows[1]], (p) => forwardMap(p, log));
  assert.equal(s[0].from, `${R}/Desperate/Shane Desperate Signs SS24`);
});

test("path rewrite uses literal prefixes, never LIKE, and quotes names", () => {
  const sql = rewriteSql("a/____New/O'Brien", "a/____New/OB");
  assert.ok(!/ like /i.test(sql));
  assert.ok(sql.includes("'a/____New/O''Brien/'"));
});

// ── Temp-dir + fake ssh/psql harness ──────────────────────────────────────────

function parseBashSingleQuoted(cmd) {
  const out = [];
  const re = /'((?:[^'\\]|'\\''|\\')*)'/g;
  // Proper bash single-quote parser: '...' with '\'' for literal quote
  let i = 0;
  while (i < cmd.length) {
    if (cmd[i] === "'") {
      i++;
      let val = "";
      while (i < cmd.length) {
        if (cmd[i] === "'") {
          if (cmd.slice(i, i + 4) === "'\\''") {
            val += "'";
            i += 4;
          } else {
            i++;
            break;
          }
        } else {
          val += cmd[i++];
        }
      }
      out.push(val);
    } else {
      i++;
    }
  }
  void re;
  return out;
}

function unquoteSql(literal) {
  return literal.slice(1, -1).replace(/''/g, "'");
}

function extractSqlStringLiterals(text) {
  const lits = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "'") {
      let end = i + 1;
      while (end < text.length) {
        if (text[end] === "'" && text[end + 1] === "'") {
          end += 2;
        } else if (text[end] === "'") {
          end++;
          break;
        } else {
          end++;
        }
      }
      lits.push(unquoteSql(text.slice(i, end)));
      i = end;
    } else {
      i++;
    }
  }
  return lits;
}

function cpLen(s) {
  return Array.from(s).length;
}
function cpLeft(s, n) {
  return Array.from(s).slice(0, n).join("");
}
function cpSubstr(s, start1) {
  return Array.from(s).slice(start1 - 1).join("");
}

function makeTempEnv({ csvRows = [], assets = [], styleGroups = [], checkouts = [], renameLog = [], autoScan = { enabled: false }, scanProgress = { status: "idle" }, dbClock } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "popdam-fr-test-"));
  const diskRoot = path.join(tmpDir, "mac");
  const logDir = path.join(tmpDir, "logs");
  fs.mkdirSync(diskRoot, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });

  const csvPath = path.join(tmpDir, "old-to-new.csv");
  const csvBody = [
    "old_path,new_path,rule",
    ...csvRows.map((r) => [r.old_path, r.new_path, r.rule].map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")),
  ].join("\n");
  fs.writeFileSync(csvPath, csvBody);

  const mapHostPath = (diskPath) => {
    const rel = path.relative(diskRoot, diskPath);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error(`unexpected path outside diskRoot: ${diskPath}`);
    }
    return path.join(diskRoot, rel);
  };

  const sshLog = [];
  const ssh = (cmd, _input) => {
    sshLog.push(cmd);
    if (cmd.includes("SYNO.Core.Share.Snapshot")) {
      return '{"success":true,"data":"GMT-05-test-snap"}';
    }
    const qs = parseBashSingleQuoted(cmd);
    // Pattern: [ -e '...' ] && echo y || echo n
    if (cmd.includes("&& echo y || echo n")) {
      const target = mapHostPath(qs[0]);
      return fs.existsSync(target) ? "y" : "n";
    }
    // Pattern: precondition check: [ -d '...' ] && echo src; ...
    if (cmd.includes("&& echo src;")) {
      const src = mapHostPath(qs[0]);
      const dsts = qs.slice(1).map(mapHostPath);
      const parts = [];
      if (fs.existsSync(src) && fs.statSync(src).isDirectory()) parts.push("src");
      if (dsts.some((d) => fs.existsSync(d))) parts.push("dst");
      return parts.join("\n");
    }
    // Pattern: [ ! -e old ] && mv -n new old && [ ! -e new ] && [ -d old ] && echo ok
    if (cmd.startsWith("[ ! -e ")) {
      const [dstCheck, src, dst, srcGone, dstDir] = qs.map(mapHostPath);
      if (fs.existsSync(dstCheck)) return "";
      if (!fs.existsSync(src)) return "";
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.renameSync(src, dst);
      if (!fs.existsSync(srcGone) && fs.existsSync(dstDir) && fs.statSync(dstDir).isDirectory()) {
        return "ok";
      }
      return "";
    }
    // Pattern: mv -n src dst && ...
    if (cmd.startsWith("mv -n ")) {
      const [src, dst] = qs.map(mapHostPath);
      if (!fs.existsSync(src)) return "";
      if (fs.existsSync(dst)) {
        if (fs.statSync(dst).isDirectory()) {
          // Real POSIX `mv -n src dst` nests src inside dst when dst is a directory
          fs.renameSync(src, path.join(dst, path.basename(src)));
          if (cmd.includes("&& echo ok")) {
            return !fs.existsSync(src) && fs.existsSync(dst) && fs.statSync(dst).isDirectory() ? "ok" : "";
          }
          return "";
        }
        return "";
      }
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.renameSync(src, dst);
      if (cmd.includes("&& echo ok")) {
        return !fs.existsSync(src) && fs.existsSync(dst) && fs.statSync(dst).isDirectory() ? "ok" : "";
      }
      return "";
    }
    throw new Error(`unhandled fake ssh command: ${cmd}`);
  };

  let nextLogId = renameLog.reduce((m, r) => Math.max(m, r.id ?? 0), 0) + 1;
  const db = {
    tables: {
      "public.assets": assets.map((a, idx) => ({ id: a.id ?? idx + 1, is_deleted: false, ...a })),
      "public.style_groups": styleGroups.map((s, idx) => ({ id: s.id ?? idx + 1, ...s })),
      "public.hygiene_findings": [],
      "public.tiff_optimization_queue": [],
      "public.scanner_ai_ignores": [],
      "public.pdf_text_samples": [],
    },
    checkouts: [...checkouts],
    renameLog: renameLog.map((r, i) => ({ id: r.id ?? i + 1, share: "mac", reverted_at: null, ...r })),
    adminConfig: { AUTO_SCAN_CONFIG: autoScan, SCAN_PROGRESS: scanProgress },
    queries: [],
  };
  const clock = dbClock ?? (() => "2026-12-02T22:00:00.000Z");

  const matchPrefix = (val, p) => val === p || cpLeft(val, cpLen(p) + 1) === `${p}/`;
  const matchUnderOnly = (val, p) => cpLeft(val, cpLen(p) + 1) === `${p}/`;

  const psql = (_dbName, sql) => {
    db.queries.push(sql);

    if (sql.includes("from dam.folder_rename_log")) {
      const shareMatch = sql.match(/where share = ('(?:''|[^'])*')/);
      if (shareMatch) {
        const share = unquoteSql(shareMatch[1]);
        const res = db.renameLog
          .filter((r) => r.share === share && r.reverted_at == null)
          .sort((a, b) => a.renamed_at.localeCompare(b.renamed_at) || a.id - b.id);
        return JSON.stringify(res);
      }
      const batchMatch = sql.match(/where batch_id = ('(?:''|[^'])*')/);
      if (batchMatch) {
        const batchId = unquoteSql(batchMatch[1]);
        const res = db.renameLog
          .filter((r) => r.batch_id === batchId && r.reverted_at == null)
          .sort((a, b) => b.renamed_at.localeCompare(a.renamed_at) || b.id - a.id);
        return JSON.stringify(res);
      }
    }

    if (sql.includes("public.infer_path_attrs")) return "";

    if (sql.includes("admin_config")) {
      return JSON.stringify({
        auto: db.adminConfig.AUTO_SCAN_CONFIG,
        progress: db.adminConfig.SCAN_PROGRESS?.status ?? null,
      });
    }

    if (sql.includes("from public.asset_checkouts")) {
      const statusMatch = sql.match(/c\.status in \(([^)]+)\)/);
      const statuses = statusMatch ? extractSqlStringLiterals(statusMatch[1]) : [];
      const prefixMatches = [...sql.matchAll(/left\(x\.relative_path, char_length\('((?:''|[^'])*)'\) \+ 1\) = '((?:''|[^'])*)'/g)];
      const prefixes = prefixMatches.map((m) => m[1].replace(/''/g, "'"));
      const count = db.checkouts.filter((c) => {
        if (!statuses.includes(c.status)) return false;
        const asset = db.tables["public.assets"].find((a) => a.id === c.asset_id);
        return asset && prefixes.some((p) => matchUnderOnly(asset.relative_path, p));
      }).length;
      return String(count);
    }

    if (sql.includes("select customer, program, count(*) from public.assets")) {
      const prefixMatches = [...sql.matchAll(/left\(relative_path, char_length\('((?:''|[^'])*)'\) \+ 1\) = '((?:''|[^'])*)'/g)];
      const prefixes = prefixMatches.map((m) => m[1].replace(/''/g, "'"));
      const grouped = new Map();
      for (const a of db.tables["public.assets"]) {
        if (a.is_deleted === true) continue;
        if (!prefixes.some((p) => matchUnderOnly(a.relative_path, p))) continue;
        const key = `${a.customer ?? ""}|${a.program ?? ""}`;
        grouped.set(key, (grouped.get(key) ?? 0) + 1);
      }
      return [...grouped.entries()]
        .sort(([k1], [k2]) => k1.localeCompare(k2))
        .map(([k, count]) => `${k}|${count}`)
        .join("\n");
    }

    if (sql.includes("select count(*) from public.assets")) {
      const m = sql.match(/char_length\('((?:''|[^'])*)'\)/);
      const p = m[1].replace(/''/g, "'");
      return String(db.tables["public.assets"].filter((a) => a.is_deleted !== true && matchUnderOnly(a.relative_path, p)).length);
    }

    if (sql.includes("select relative_path from public.assets")) {
      const prefixMatches = [...sql.matchAll(/left\(relative_path, char_length\('((?:''|[^'])*)'\) \+ 1\) = '((?:''|[^'])*)'/g)];
      const prefixes = prefixMatches.map((m) => m[1].replace(/''/g, "'"));
      return db.tables["public.assets"]
        .filter((a) => a.is_deleted !== true && prefixes.some((p) => matchUnderOnly(a.relative_path, p)))
        .slice(0, 20)
        .map((a) => a.relative_path)
        .join("\n");
    }

    if (sql.startsWith("begin;")) {
      let returnedTs = "";
      const insMatch = sql.match(/insert into dam\.folder_rename_log[\s\S]*?values \(([\s\S]*?)\)\s*returning renamed_at;/);
      if (insMatch) {
        const lits = extractSqlStringLiterals(insMatch[1]);
        const [share, old_path, new_path, batch_id, rule] = lits;
        const renamed_at = clock();
        db.renameLog.push({ id: nextLogId++, share, old_path, new_path, renamed_at, batch_id, rule, reverted_at: null });
        returnedTs = renamed_at;
      }

      const doBlocks = [...sql.matchAll(/do (\$[A-Za-z0-9_]*\$)([\s\S]*?)end \1;/g)];
      assert.equal(doBlocks.length, PATH_COLUMNS.length, "expected one do block per PATH_COLUMNS entry");
      for (const block of doBlocks) {
        const tag = block[1];
        const body = block[2];
        // Simulate Postgres dollar-quoting rule: bare tag inside body is a syntax error
        assert.ok(!body.includes(tag), `dollar tag ${tag} appeared inside SQL body`);
        const updMatch = body.match(/update (\S+) set (\S+) = ('(?:''|[^'])*') \|\| substr\(\2, char_length\(('(?:''|[^'])*')\) \+ 1\)/);
        assert.ok(updMatch, `unexpected update SQL: ${body}`);
        const table = updMatch[1];
        const col = updMatch[2];
        const to = unquoteSql(updMatch[3]);
        const from = unquoteSql(updMatch[4]);
        for (const row of db.tables[table]) {
          const val = row[col];
          if (val && matchPrefix(val, from)) {
            row[col] = to + cpSubstr(val, cpLen(from) + 1);
          }
        }
      }

      const revMatch = sql.match(/update dam\.folder_rename_log set reverted_at = now\(\) where id = (\d+);/);
      if (revMatch) {
        const id = Number(revMatch[1]);
        const row = db.renameLog.find((r) => r.id === id);
        if (row) row.reverted_at = clock();
      }

      return returnedTs;
    }

    throw new Error(`unhandled fake psql query: ${sql}`);
  };

  const makeDirs = (relPaths) => {
    for (const rel of relPaths) fs.mkdirSync(path.join(diskRoot, rel), { recursive: true });
  };
  const writeFiles = (relPaths) => {
    for (const rel of relPaths) {
      const full = path.join(diskRoot, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, `content:${rel}`);
    }
  };
  const cleanup = () => fs.rmSync(tmpDir, { recursive: true, force: true });

  return { tmpDir, diskRoot, logDir, csvPath, ssh, sshLog, psql, db, makeDirs, writeFiles, cleanup };
}

// ── Step 3-8 Integration & Adversarial Tests (§10) ───────────────────────────

test("customer alias drift stops the finished batch before any rename", async (t) => {
  const parent = "Decor/Character Licensed/____New Structure/In Dev/Cust Adopted/_FINISHED";
  const rows = [["Ollie's_finished", "Ollies"], ["POP Shelf_finished", "Popshelf"]].map(([from, to]) => ({
    old_path: `${parent}/${from}`, new_path: `${parent}/${to}`, rule: "customer_alias+drop_finished_suffix",
  }));
  const env = makeTempEnv({ csvRows: rows, assets: [] });
  t.after(env.cleanup);
  env.makeDirs(rows.map((row) => row.old_path));
  const psql = (db, sql) => {
    if (!sql.includes("public.infer_path_attrs")) return env.psql(db, sql);
    assert.match(sql, /Ollie''s_finished/);
    assert.match(sql, /POP Shelf_finished/);
    return rows.map((row) => row.old_path).join("\n");
  };
  await assert.rejects(run(
    ["--db", "preview", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", parent],
    { ssh: env.ssh, psql, logDir: env.logDir },
  ), /preconditions failed/);
  const log = fs.readFileSync(path.join(env.logDir, fs.readdirSync(env.logDir)[0]), "utf8");
  assert.match(log, /database customer would change/);
  for (const row of rows) assert.ok(fs.existsSync(path.join(env.diskRoot, row.old_path)));
  assert.equal(env.db.renameLog.length, 0);
});

test("precondition failure aborts untouched and writes run log", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "A/Old", new_path: "A/New", rule: "r" }],
    assets: [{ relative_path: "A/Old/f.ai", customer: "Cust", program: "Prog" }],
  });
  t.after(env.cleanup);
  env.makeDirs(["A/Old", "A/New"]); // target already exists!

  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "A", "--batch-label", "t-precond", "--sharesync-checked", "tester now", "--no-snapshot"],
      { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
    ),
    /preconditions failed/,
  );

  assert.ok(fs.existsSync(path.join(env.diskRoot, "A/Old")));
  assert.ok(!env.db.queries.some((q) => q.includes("insert into dam.folder_rename_log")));
  const logs = fs.readdirSync(env.logDir);
  assert.equal(logs.length, 1);
  const logText = fs.readFileSync(path.join(env.logDir, logs[0]), "utf8");
  assert.match(logText, /target already exists: A\/New/);
  assert.match(logText, /stopped: preconditions failed/);
});

test("already-renamed rows are skipped across inner and outer batches", async (t) => {
  const csvRows = [
    { old_path: "Root/In Dev/Desperate Signs/Shane Desperate Signs SS24", new_path: "Root/In Dev/Desperate/SS24", rule: "strip_customer" },
    { old_path: "Root/In Dev/Desperate Signs", new_path: "Root/In Dev/Desperate", rule: "customer_alias" },
    { old_path: "Root/In Dev/Other", new_path: "Root/In Dev/Oth", rule: "abbr" },
  ];
  // Simulate Desperate pilot having already renamed child then parent in batch b1:
  const renameLog = [
    { id: 1, batch_id: "b1111111-1111-4111-8111-111111111111", old_path: "Root/In Dev/Desperate Signs/Shane Desperate Signs SS24", new_path: "Root/In Dev/Desperate Signs/SS24", renamed_at: "2026-11-24T20:12:00.000Z", rule: "strip_customer" },
    { id: 2, batch_id: "b1111111-1111-4111-8111-111111111111", old_path: "Root/In Dev/Desperate Signs", new_path: "Root/In Dev/Desperate", renamed_at: "2026-11-24T20:13:00.000Z", rule: "customer_alias" },
  ];
  const env = makeTempEnv({
    csvRows,
    renameLog,
    assets: [
      { relative_path: "Root/In Dev/Desperate/SS24/a.ai", customer: "Desperate Signs", program: "SS24" },
      { relative_path: "Root/In Dev/Other/b.ai", customer: "Other", program: "" },
    ],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/In Dev/Desperate/SS24/a.ai", "Root/In Dev/Other/b.ai"]);

  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/In Dev", "--batch-label", "skip-test", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(res.skipped.length, 2);
  assert.equal(res.steps.length, 1);
  assert.equal(res.steps[0].from, "Root/In Dev/Other");
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/In Dev/Oth/b.ai")));
  const logText = fs.readFileSync(res.logPath, "utf8");
  assert.match(logText, /already renamed in batch b1111111-1111-4111-8111-111111111111/);
});

test("empty batch exits cleanly without touching snapshot, preconditions, or SQL", async (t) => {
  const csvRows = [
    { old_path: "Root/Desperate Signs", new_path: "Root/Desperate", rule: "customer_alias" },
  ];
  const renameLog = [
    { id: 1, batch_id: "b2222222-2222-4222-8222-222222222222", old_path: "Root/Desperate Signs", new_path: "Root/Desperate", renamed_at: "2026-11-24T20:13:00.000Z", rule: "customer_alias" },
  ];
  const env = makeTempEnv({ csvRows, renameLog });
  t.after(env.cleanup);

  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root", "--batch-label", "empty-ok"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(res.nothingToDo, true);
  assert.equal(env.sshLog.length, 0);
  // Only the initial logRows select ran; no scan, checkout, count, or customer/program SQL ran.
  assert.equal(env.db.queries.length, 1);
  const logText = fs.readFileSync(res.logPath, "utf8");
  assert.match(logText, /nothing to do/);
  assert.match(logText, /already renamed in batch b2222222-2222-4222-8222-222222222222/);
});

test("deepest-first order renames child before parent on disk and DB", async (t) => {
  const env = makeTempEnv({
    csvRows: [
      { old_path: "Root/Customer", new_path: "Root/Cust", rule: "abbr" },
      { old_path: "Root/Customer/Customer Sub", new_path: "Root/Cust/Sub", rule: "strip" },
    ],
    assets: [{ relative_path: "Root/Customer/Customer Sub/art.psd", customer: "Customer", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Customer/Customer Sub/art.psd"]);

  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Customer", "--batch-label", "deep-first", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(res.ok, true);
  assert.deepEqual(
    env.db.renameLog.map((r) => [r.old_path, r.new_path]),
    [
      ["Root/Customer/Customer Sub", "Root/Customer/Sub"],
      ["Root/Customer", "Root/Cust"],
    ],
  );
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/Cust/Sub/art.psd")));
  assert.equal(env.db.tables["public.assets"][0].relative_path, "Root/Cust/Sub/art.psd");
});

test("prefix replacement is literal for _ and %", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/50%_off", new_path: "Root/half_off", rule: "abbr" }],
    assets: [
      { relative_path: "Root/50%_off/a.ai", customer: "C", program: "P" },
      { relative_path: "Root/50Xoff/b.ai", customer: "C", program: "P" },
      { relative_path: "Root/50XXoff/c.ai", customer: "C", program: "P" },
      { relative_path: "Root/50%_off_extra/d.ai", customer: "C", program: "P" },
    ],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/50%_off/a.ai"]);

  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/50%_off", "--batch-label", "wildcards", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(res.ok, true);
  assert.deepEqual(
    env.db.tables["public.assets"].map((a) => a.relative_path),
    [
      "Root/half_off/a.ai",
      "Root/50Xoff/b.ai",
      "Root/50XXoff/c.ai",
      "Root/50%_off_extra/d.ai",
    ],
  );
});

test("path containing $$ rewrites exactly without dollar-tag breakout", async (t) => {
  const sql = rewriteSql("Root/$$Money", "Root/Cash$$");
  assert.ok(!/do \$\$/i.test(sql), "must not use bare $$");
  assert.match(sql, /do \$fr_[0-9a-f]{8}\$/);

  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/$$Money", new_path: "Root/Cash$$", rule: "abbr" }],
    assets: [{ relative_path: "Root/$$Money/f.ai", customer: "C", program: "P" }],
    styleGroups: [{ folder_path: "Root/$$Money" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/$$Money/f.ai"]);

  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/$$Money", "--batch-label", "dollars", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(res.ok, true);
  assert.equal(env.db.tables["public.assets"][0].relative_path, "Root/Cash$$/f.ai");
  assert.equal(env.db.tables["public.style_groups"][0].folder_path, "Root/Cash$$");
});

test("emoji path prefix length is exact using char_length", async (t) => {
  const from = "Root/🎨_Art";
  const to = "Root/Art";
  const sql = rewriteSql(from, to);
  assert.ok(sql.includes(`char_length('Root/🎨_Art')`), "SQL must use char_length");
  assert.ok(!sql.includes(` ${from.length + 1})`), "SQL must not hardcode UTF-16 length");

  const env = makeTempEnv({
    csvRows: [{ old_path: from, new_path: to, rule: "emoji" }],
    assets: [
      { relative_path: "Root/🎨_Art/file.psd", customer: "C", program: "P" },
      { relative_path: "Root/🎨_Art2/other.psd", customer: "C", program: "P" },
    ],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/🎨_Art/file.psd", "Root/🎨_Art2/other.psd"]);

  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", from, "--batch-label", "emoji-test", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(res.ok, true);
  assert.equal(env.db.tables["public.assets"][0].relative_path, "Root/Art/file.psd");
  assert.equal(env.db.tables["public.assets"][1].relative_path, "Root/🎨_Art2/other.psd");
});

test("label with quote or unsafe characters is rejected and snapshot quotes safely", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/A", new_path: "Root/B", rule: "r" }],
  });
  t.after(env.cleanup);

  for (const bad of ["a'; rm -rf x; '", 'a"b', "a\\b", "has space", ""]) {
    await assert.rejects(
      run(
        ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/A", "--batch-label", bad, "--sharesync-checked", "tester now"],
        { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
      ),
      /invalid --batch-label/,
    );
  }
  assert.equal(fs.readdirSync(env.logDir).length, 0);

  let capturedScript = "";
  const snapOut = snapshot("valid-label_1.0", (script) => {
    capturedScript = script;
    return '{"success":true,"data":"snap-1"}';
  }, "pw");
  assert.equal(snapOut, "snap-1");
  assert.ok(capturedScript.includes(`'snapinfo={"desc":"valid-label_1.0","lock":true}'`));
  assert.throws(() => snapshot("bad'label", () => "", "pw"), /invalid snapshot label/);
});

test("in-flight check-in statuses block the batch", async (t) => {
  assert.deepEqual(ACTIVE_CHECKOUT_STATUSES, ["active", "checkin_queued", "uploading", "verifying"]);

  for (const status of ["uploading", "checkin_queued", "verifying", "active"]) {
    const env = makeTempEnv({
      csvRows: [{ old_path: "Root/A", new_path: "Root/B", rule: "r" }],
      assets: [{ id: 42, relative_path: "Root/A/f.psd", customer: "C", program: "P" }],
      checkouts: [{ asset_id: 42, status }],
    });
    t.after(env.cleanup);
    env.makeDirs(["Root/A"]);

    await assert.rejects(
      run(
        ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/A", "--batch-label", `chk-${status}`, "--sharesync-checked", "tester now", "--no-snapshot"],
        { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
      ),
      /preconditions failed/,
    );
    assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/A")));
  }
});

test("rename failure names the batch id and writes run log", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/A", new_path: "Root/B", rule: "r" }],
    assets: [{ relative_path: "Root/A/f.psd", customer: "C", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/A/f.psd"]);

  const failingSsh = (cmd, input) => {
    if (cmd.includes("mv -n ")) throw new Error("ssh permission denied");
    return env.ssh(cmd, input);
  };

  let err;
  try {
    await run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/A", "--batch-label", "mv-fail", "--sharesync-checked", "tester now", "--no-snapshot"],
      { ssh: failingSsh, psql: env.psql, logDir: env.logDir },
    );
  } catch (e) {
    err = e;
  }
  assert.ok(err);
  const logs = fs.readdirSync(env.logDir);
  assert.equal(logs.length, 1);
  const logText = fs.readFileSync(path.join(env.logDir, logs[0]), "utf8");
  const batchId = logText.match(/batch_id: ([0-9a-f-]+)/)[1];
  assert.ok(err.message.includes(batchId), "error must name batch id");
  assert.ok(err.message.includes(`--revert ${batchId}`));
  assert.ok(logText.includes(`stopped: rename failed for Root/A; batch ${batchId}`));
});

test("db failure moves folder back and restores disk tree", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/A", new_path: "Root/B", rule: "r" }],
    assets: [{ relative_path: "Root/A/f.psd", customer: "C", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/A/f.psd"]);

  const failingPsql = (dbName, sql) => {
    if (sql.startsWith("begin;")) throw new Error("deadlock detected");
    return env.psql(dbName, sql);
  };

  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/A", "--batch-label", "db-fail", "--sharesync-checked", "tester now", "--no-snapshot"],
      { ssh: env.ssh, psql: failingPsql, logDir: env.logDir },
    ),
    /database update failed for Root\/A; that folder was renamed back\. deadlock detected/,
  );

  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/A/f.psd")));
  assert.ok(!fs.existsSync(path.join(env.diskRoot, "Root/B")));
  assert.equal(env.db.renameLog.length, 0);
  const logs = fs.readdirSync(env.logDir);
  assert.equal(logs.length, 1);
});

test("rollback failure keeps both DB error and left-folder error with batch id", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/A", new_path: "Root/B", rule: "r" }],
    assets: [{ relative_path: "Root/A/f.psd", customer: "C", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/A/f.psd"]);

  const failingPsql = (dbName, sql) => {
    if (sql.startsWith("begin;")) throw new Error("statement timeout");
    return env.psql(dbName, sql);
  };
  let mvCount = 0;
  const sshRollbackFail = (cmd, input) => {
    if (cmd.includes("mv -n ")) {
      mvCount++;
      if (mvCount === 2) throw new Error("nas disconnected");
    }
    return env.ssh(cmd, input);
  };

  let err;
  try {
    await run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/A", "--batch-label", "rb-fail", "--sharesync-checked", "tester now", "--no-snapshot"],
      { ssh: sshRollbackFail, psql: failingPsql, logDir: env.logDir },
    );
  } catch (e) {
    err = e;
  }
  assert.ok(err);
  const logs = fs.readdirSync(env.logDir);
  const batchId = fs.readFileSync(path.join(env.logDir, logs[0]), "utf8").match(/batch_id: ([0-9a-f-]+)/)[1];
  assert.match(err.message, /statement timeout/);
  assert.match(err.message, /nas disconnected/);
  assert.ok(err.message.includes(`folder left at Root/B (not logged in DB) — move Root/B back to Root/A manually before running --revert ${batchId}`));
});

test("revert refuses when old path exists on disk", async (t) => {
  const env = makeTempEnv({
    csvRows: [
      { old_path: "Root/Cust", new_path: "Root/C", rule: "abbr" },
    ],
    assets: [{ relative_path: "Root/Cust/a.ai", customer: "Cust", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Cust/a.ai"]);

  const fwd = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Cust", "--batch-label", "fwd", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );
  // Recreate the old path to create a collision that would nest under unsafe mv -n
  env.makeDirs(["Root/Cust"]);

  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--revert", fwd.batchId, "--batch-label", "rev-coll", "--sharesync-checked", "tester now"],
      { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
    ),
    /revert preconditions failed/,
  );

  // Neither folder was nested or moved; DB row stays un-reverted
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/C/a.ai")));
  assert.ok(!fs.existsSync(path.join(env.diskRoot, "Root/Cust/C")));
  assert.equal(env.db.renameLog[0].reverted_at, null);
  const revLog = fs.readFileSync(path.join(env.logDir, `run-revert-rev-coll-${fwd.batchId.slice(0, 8)}.md`), "utf8");
  assert.match(revLog, /target already exists: Root\/Cust/);
});

test("revert restores multi-level tree and DB paths exactly", async (t) => {
  const env = makeTempEnv({
    csvRows: [
      { old_path: "Root/Desperate Signs", new_path: "Root/Desperate", rule: "customer_alias" },
      { old_path: "Root/Desperate Signs/Shane Desperate Signs SS24", new_path: "Root/Desperate/SS24", rule: "strip_customer" },
    ],
    assets: [
      { relative_path: "Root/Desperate Signs/top.ai", customer: "Desperate Signs", program: "Top" },
      { relative_path: "Root/Desperate Signs/Shane Desperate Signs SS24/sub.ai", customer: "Desperate Signs", program: "SS24" },
    ],
    styleGroups: [{ folder_path: "Root/Desperate Signs/Shane Desperate Signs SS24" }],
    dbClock: () => "2026-12-02T23:45:00.000Z",
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Desperate Signs/top.ai", "Root/Desperate Signs/Shane Desperate Signs SS24/sub.ai"]);

  const fwd = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Desperate Signs", "--batch-label", "fwd-multi", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir, now: () => "2026-12-02T21:00:00.000Z" },
  );
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/Desperate/top.ai")));
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/Desperate/SS24/sub.ai")));

  const rev = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--revert", fwd.batchId, "--batch-label", "rev-multi", "--sharesync-checked", "tester now"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  assert.equal(rev.ok, true);
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/Desperate Signs/top.ai")));
  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/Desperate Signs/Shane Desperate Signs SS24/sub.ai")));
  assert.ok(!fs.existsSync(path.join(env.diskRoot, "Root/Desperate")));
  assert.deepEqual(
    env.db.tables["public.assets"].map((a) => a.relative_path),
    ["Root/Desperate Signs/top.ai", "Root/Desperate Signs/Shane Desperate Signs SS24/sub.ai"],
  );
  assert.equal(env.db.tables["public.style_groups"][0].folder_path, "Root/Desperate Signs/Shane Desperate Signs SS24");
  assert.ok(env.db.renameLog.every((r) => r.reverted_at === "2026-12-02T23:45:00.000Z"));
});

test("run log is written when the batch stops and records ShareSync, scan state, DB clock, and customer/program", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/Desperate Signs", new_path: "Root/Desperate", rule: "customer_alias" }],
    assets: [
      { relative_path: "Root/Desperate Signs/a.ai", customer: "Desperate Signs", program: "SS24" },
      { relative_path: "Root/Desperate Signs/b.ai", customer: "Desperate Signs", program: "FH24" },
    ],
    autoScan: { enabled: false, intervalHours: 2 },
    scanProgress: { status: "idle" },
    dbClock: () => "2026-12-02T22:15:30.000Z",
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Desperate Signs/a.ai", "Root/Desperate Signs/b.ai"]);

  // 1) Missing --sharesync-checked on prod stops and still writes a run log
  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Desperate Signs", "--batch-label", "missing-ss", "--no-snapshot"],
      { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
    ),
    /preconditions failed/,
  );
  const failLog = fs.readFileSync(
    path.join(env.logDir, fs.readdirSync(env.logDir).find((f) => f.includes("missing-ss"))),
    "utf8",
  );
  assert.match(failLog, /ShareSync: NOT VERIFIED/);
  assert.match(failLog, /AUTO_SCAN_CONFIG: \{"enabled":false,"intervalHours":2\}/);
  assert.match(failLog, /SCAN_PROGRESS: "idle"/);
  assert.match(failLog, /stopped: preconditions failed/);

  // 2) Valid run records ShareSync, scan state, customer/program before/after, DB clock, and scan reminder
  const res = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Desperate Signs", "--batch-label", "full-log", "--sharesync-checked", "Albert 9:15 PM EST"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir, now: () => "2026-12-02T19:00:00.000Z" },
  );
  const okLog = fs.readFileSync(res.logPath, "utf8");
  assert.match(okLog, /ShareSync: verified \(Albert 9:15 PM EST\)/);
  assert.match(okLog, /AUTO_SCAN_CONFIG: \{"enabled":false,"intervalHours":2\}/);
  assert.match(okLog, /SCAN_PROGRESS: "idle"/);
  assert.match(okLog, /locked snapshot of share mac: GMT-05-test-snap/);
  assert.match(okLog, /2026-12-02T22:15:30\.000Z Root\/Desperate Signs → Desperate/);
  assert.match(okLog, /## Customer \/ program \(before\)[\s\S]*Desperate Signs \/ FH24: 1[\s\S]*Desperate Signs \/ SS24: 1/);
  assert.match(okLog, /## Customer \/ program \(after\)[\s\S]*Desperate Signs \/ FH24: 1[\s\S]*Desperate Signs \/ SS24: 1/);
  assert.match(okLog, /ok customer counts unchanged/);
  assert.match(okLog, /Turn automatic scanning back on/);
});

test("customer change in postconditions is flagged as FAIL", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/Desperate Signs", new_path: "Root/Desperate", rule: "customer_alias" }],
    assets: [{ relative_path: "Root/Desperate Signs/a.ai", customer: "Desperate Signs", program: "SS24" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Desperate Signs/a.ai"]);

  // Simulate a trigger drift that changes customer after the DB update
  const mutatingPsql = (dbName, sql) => {
    const out = env.psql(dbName, sql);
    if (sql.startsWith("begin;")) {
      env.db.tables["public.assets"][0].customer = "Desperate";
    }
    return out;
  };

  const res = await run(
    ["--db", "preview", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Desperate Signs", "--batch-label", "cust-drift", "--no-snapshot"],
    { ssh: env.ssh, psql: mutatingPsql, logDir: env.logDir },
  );
  assert.equal(res.ok, false);
  const logText = fs.readFileSync(res.logPath, "utf8");
  assert.match(logText, /ShareSync: not checked \(preview, scratch preview/);
  assert.match(logText, /FAIL customer changed: Desperate Signs: 1 → 0; Desperate: 0 → 1/);
  assert.match(logText, /result: PROBLEMS/);
});

test("revert db failure moves folder back and writes revert log", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/Cust", new_path: "Root/C", rule: "abbr" }],
    assets: [{ relative_path: "Root/Cust/a.ai", customer: "Cust", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Cust/a.ai"]);

  const fwd = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Cust", "--batch-label", "fwd-rb", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  const failingRevPsql = (dbName, sql) => {
    if (sql.startsWith("begin;")) throw new Error("revert tx failed");
    return env.psql(dbName, sql);
  };

  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--revert", fwd.batchId, "--batch-label", "rev-db-fail", "--sharesync-checked", "tester now"],
      { ssh: env.ssh, psql: failingRevPsql, logDir: env.logDir },
    ),
    /revert database update failed for Root\/C; that folder was moved back\. revert tx failed/,
  );

  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/C/a.ai")));
  assert.ok(!fs.existsSync(path.join(env.diskRoot, "Root/Cust")));
  assert.equal(env.db.renameLog[0].reverted_at, null);
  const revLog = fs.readFileSync(path.join(env.logDir, `run-revert-rev-db-fail-${fwd.batchId.slice(0, 8)}.md`), "utf8");
  assert.match(revLog, /stopped: revert database update failed/);
});

test("forward mv-time guard refuses without nesting if target appears after preconditions pass", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/A", new_path: "Root/B", rule: "r" }],
    assets: [{ relative_path: "Root/A/f.psd", customer: "C", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/A/f.psd"]);

  const raceSsh = (cmd, input) => {
    const out = env.ssh(cmd, input);
    if (cmd.includes("&& echo src;")) {
      env.makeDirs(["Root/B"]);
    }
    return out;
  };

  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/A", "--batch-label", "fwd-race", "--sharesync-checked", "tester now", "--no-snapshot"],
      { ssh: raceSsh, psql: env.psql, logDir: env.logDir },
    ),
    /rename failed/,
  );

  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/A/f.psd")));
  assert.ok(!fs.existsSync(path.join(env.diskRoot, "Root/B/A")));
  assert.equal(env.db.renameLog.length, 0);
});

test("revert mv-time guard refuses without nesting if old path appears after preconditions pass", async (t) => {
  const env = makeTempEnv({
    csvRows: [{ old_path: "Root/Cust", new_path: "Root/C", rule: "abbr" }],
    assets: [{ relative_path: "Root/Cust/a.ai", customer: "Cust", program: "P" }],
  });
  t.after(env.cleanup);
  env.writeFiles(["Root/Cust/a.ai"]);

  const fwd = await run(
    ["--db", "prod", "--disk-root", env.diskRoot, "--csv", env.csvPath, "--match", "Root/Cust", "--batch-label", "fwd-r6", "--sharesync-checked", "tester now", "--no-snapshot"],
    { ssh: env.ssh, psql: env.psql, logDir: env.logDir },
  );

  const raceSsh = (cmd, input) => {
    const out = env.ssh(cmd, input);
    if (cmd.includes("&& echo src;")) {
      env.makeDirs(["Root/Cust"]);
    }
    return out;
  };

  await assert.rejects(
    run(
      ["--db", "prod", "--disk-root", env.diskRoot, "--revert", fwd.batchId, "--batch-label", "rev-race", "--sharesync-checked", "tester now"],
      { ssh: raceSsh, psql: env.psql, logDir: env.logDir },
    ),
    /revert rename failed/,
  );

  assert.ok(fs.existsSync(path.join(env.diskRoot, "Root/C/a.ai")));
  assert.ok(!fs.existsSync(path.join(env.diskRoot, "Root/Cust/C")));
  assert.equal(env.db.renameLog[0].reverted_at, null);
});

test("planSteps scales cleanly across large logs with parent and child renames", () => {
  const csv = [];
  const log = [];
  for (let i = 0; i < 200; i++) {
    csv.push({ old_path: `Top${i}`, new_path: `T${i}`, rule: "top" });
    csv.push({ old_path: `Top${i}/Folder ${i} Name`, new_path: `T${i}/F${i}`, rule: "child" });
    csv.push({ old_path: `Top${i}/Pending ${i}`, new_path: `T${i}/P${i}`, rule: "child" });
  }
  // 2000 log rows: mix already-done parent-first and child-first entries plus unrelated history
  for (let i = 0; i < 100; i++) {
    log.push({ old_path: `Top${i}`, new_path: `T${i}` });
    log.push({ old_path: `T${i}/Folder ${i} Name`, new_path: `T${i}/F${i}` });
  }
  for (let i = 100; i < 200; i++) {
    log.push({ old_path: `Top${i}/Folder ${i} Name`, new_path: `Top${i}/F${i}` });
    log.push({ old_path: `Top${i}`, new_path: `T${i}` });
  }
  while (log.length < 2000) {
    const k = log.length;
    log.push({ old_path: `Other/${k}/Old`, new_path: `Other/${k}/New` });
  }

  const t0 = performance.now();
  const steps = planSteps(csv, (p) => forwardMap(p, log), log);
  const elapsedMs = performance.now() - t0;

  assert.equal(steps.length, 200);
  assert.ok(steps.every((s, idx) => s.from === `T${idx}/Pending ${idx}` || s.from.startsWith("T")));
  assert.ok(elapsedMs < 2000, `expected <2000ms, got ${elapsedMs.toFixed(1)}ms`);
});
