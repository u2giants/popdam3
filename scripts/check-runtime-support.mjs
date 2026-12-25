#!/usr/bin/env node
/**
 * Checks Electron and Node.js runtime versions declared in this repository
 * against endoflife.date support schedules (issue #2186, step 5).
 *
 * Advisory only: exits 0 even when findings exist or when endoflife.date is
 * unreachable. Never blocks a merge.
 *
 * Usage:
 *   node scripts/check-runtime-support.mjs [--report path] [--warn-days N] [--today YYYY-MM-DD]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DEFAULT_WARN_DAYS = 60;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_API_BASE = "https://endoflife.date/api";
export const ISSUE_MARKER = "<!-- runtime-support-check -->";
export const ISSUE_TITLE = "Runtime support: Electron or Node version is ended or within 60 days of end-of-life";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SKIP_DIRS = new Set(["shared-db", "node_modules", ".git", "dist", "out", "docs", "HANDOFF.d"]);

/**
 * Extracts the major release cycle (e.g. "24", "45") from a version string,
 * Docker tag, npm range, or quoted YAML scalar. Returns null if unparseable.
 */
export function parseMajorCycle(raw) {
  if (raw === null || raw === undefined) return null;
  let value = String(raw).trim();
  // Strip trailing inline YAML/shell comments (e.g. `"24" # comment`).
  value = value.replace(/\s+#.*$/, "").trim();
  // Strip surrounding single or double quotes.
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  if (!value) return null;
  // Strip leading range/prefix characters: v, ^, ~, >=, >, =.
  value = value.replace(/^(?:>=|>|~|\^|=|v)+/i, "").trim();
  const match = value.match(/^(\d+)(?:\.[\dx*]+)*(?:[-+].*)?$/i);
  if (!match) return null;
  return String(Number.parseInt(match[1], 10));
}

function readJsonIfExists(fullPath) {
  if (!existsSync(fullPath)) return null;
  return JSON.parse(readFileSync(fullPath, "utf8"));
}

function listSubdirs(parentDir) {
  if (!existsSync(parentDir)) return [];
  return readdirSync(parentDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !SKIP_DIRS.has(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function addRuntime(target, parseErrors, product, raw, source) {
  const cycle = parseMajorCycle(raw);
  if (!cycle) {
    parseErrors.push({ product, raw: String(raw), source });
    return;
  }
  target.push({ product, cycle, raw: String(raw).trim(), source });
}

function readVersionFile(rootDir, relPath, runtimes, parseErrors, seenVersionFiles) {
  const normalized = relPath.replace(/\\/g, "/");
  if (seenVersionFiles.has(normalized)) return;
  const fullPath = resolve(rootDir, normalized);
  if (!existsSync(fullPath)) {
    parseErrors.push({ product: "nodejs", raw: `<missing file: ${normalized}>`, source: normalized });
    return;
  }
  seenVersionFiles.add(normalized);
  const content = readFileSync(fullPath, "utf8").trim();
  addRuntime(runtimes, parseErrors, "nodejs", content, normalized);
}

/**
 * Collects Electron and Node.js runtime declarations from workflows,
 * version files, Dockerfiles, and package.json files (ignoring @types/node).
 */
export function collectRepoRuntimes(rootDir = ROOT) {
  const runtimes = [];
  const parseErrors = [];
  const seenVersionFiles = new Set();

  // 1. Version files (.node-version / .nvmrc) at root and apps/*/.
  for (const name of [".node-version", ".nvmrc"]) {
    if (existsSync(resolve(rootDir, name))) {
      readVersionFile(rootDir, name, runtimes, parseErrors, seenVersionFiles);
    }
  }
  for (const app of listSubdirs(resolve(rootDir, "apps"))) {
    for (const name of [".node-version", ".nvmrc"]) {
      const rel = posix.join("apps", app, name);
      if (existsSync(resolve(rootDir, rel))) {
        readVersionFile(rootDir, rel, runtimes, parseErrors, seenVersionFiles);
      }
    }
  }

  // 2. GitHub Actions workflows.
  const workflowDir = resolve(rootDir, ".github/workflows");
  if (existsSync(workflowDir)) {
    const entries = readdirSync(workflowDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.ya?ml$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort();
    for (const file of entries) {
      const rel = posix.join(".github/workflows", file);
      const lines = readFileSync(resolve(workflowDir, file), "utf8").split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const versionMatch = line.match(/^\s*node-version:\s*(.+?)\s*$/);
        if (versionMatch) {
          const raw = versionMatch[1].replace(/\s+#.*$/, "").trim();
          if (raw.includes("${{")) continue;
          addRuntime(runtimes, parseErrors, "nodejs", raw, `${rel}:${i + 1}`);
          continue;
        }
        const fileMatch = line.match(/^\s*node-version-file:\s*(.+?)\s*$/);
        if (fileMatch) {
          const raw = fileMatch[1].replace(/\s+#.*$/, "").trim().replace(/^['"]|['"]$/g, "");
          if (raw && !raw.includes("${{")) {
            readVersionFile(rootDir, raw, runtimes, parseErrors, seenVersionFiles);
          }
        }
      }
    }
  }

  // 3. Dockerfiles at root and apps/*/.
  const dockerfileRels = ["Dockerfile", "Dockerfile.ci"];
  for (const app of listSubdirs(resolve(rootDir, "apps"))) {
    dockerfileRels.push(posix.join("apps", app, "Dockerfile"));
  }
  for (const rel of dockerfileRels) {
    const fullPath = resolve(rootDir, rel);
    if (!existsSync(fullPath)) continue;
    const lines = readFileSync(fullPath, "utf8").split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const match = lines[i].match(/^\s*FROM\s+node:([^\s]+)/i);
      if (!match) continue;
      const tag = match[1].trim();
      if (tag.includes("${")) continue;
      addRuntime(runtimes, parseErrors, "nodejs", tag, `${rel}:${i + 1}`);
    }
  }

  // 4. package.json files (electron dependencies and engines.node only; never @types/node).
  const packageRels = ["package.json"];
  for (const group of ["apps", "packages"]) {
    for (const sub of listSubdirs(resolve(rootDir, group))) {
      packageRels.push(posix.join(group, sub, "package.json"));
    }
  }
  for (const rel of packageRels) {
    const pkg = readJsonIfExists(resolve(rootDir, rel));
    if (!pkg || typeof pkg !== "object") continue;
    for (const section of ["dependencies", "devDependencies"]) {
      const electronVersion = pkg[section]?.electron;
      if (typeof electronVersion === "string" && electronVersion.trim() !== "") {
        addRuntime(runtimes, parseErrors, "electron", electronVersion, `${rel} (${section}.electron)`);
      }
    }
    const engineNode = pkg.engines?.node;
    if (typeof engineNode === "string" && engineNode.trim() !== "") {
      addRuntime(runtimes, parseErrors, "nodejs", engineNode, `${rel} (engines.node)`);
    }
  }

  return { runtimes, parseErrors };
}

/**
 * Validates and returns the release-cycle array from endoflife.date.
 */
export async function fetchSupportSchedule(
  product,
  { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, apiBase = DEFAULT_API_BASE } = {},
) {
  const url = `${apiBase.replace(/\/$/, "")}/${encodeURIComponent(product)}.json`;
  const response = await fetchImpl(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response || !response.ok) {
    const status = response?.status ?? "unknown";
    throw new Error(`endoflife.date returned HTTP ${status} for ${product}`);
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`endoflife.date returned invalid JSON for ${product}`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error(`endoflife.date returned an unexpected format for ${product}`);
  }
  for (const entry of data) {
    if (!entry || typeof entry !== "object") {
      throw new Error(`endoflife.date returned a malformed entry for ${product}`);
    }
    const validCycle = typeof entry.cycle === "string" || typeof entry.cycle === "number";
    const validEol = typeof entry.eol === "boolean" || (typeof entry.eol === "string" && DATE_RE.test(entry.eol));
    if (!validCycle || !validEol) {
      throw new Error(`endoflife.date entry for ${product} is missing cycle or valid eol`);
    }
  }
  return data;
}

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Compares collected repository runtimes against fetched endoflife.date schedules.
 */
export function evaluateRuntimeSupport({ runtimes, schedules, today = utcToday(), warnDays = DEFAULT_WARN_DAYS }) {
  if (!DATE_RE.test(today)) {
    throw new Error(`invalid today date "${today}" (expected YYYY-MM-DD)`);
  }
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const warnings = [];
  const grouped = new Map();

  for (const entry of runtimes) {
    const key = `${entry.product}:${entry.cycle}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        product: entry.product,
        cycle: String(entry.cycle),
        sources: new Set(),
      });
    }
    grouped.get(key).sources.add(entry.source);
  }

  const results = [];
  for (const item of grouped.values()) {
    const sources = [...item.sources].sort();
    const schedule = schedules?.[item.product];
    if (!Array.isArray(schedule) || schedule.length === 0) {
      warnings.push(`No support schedule loaded for ${item.product} ${item.cycle}`);
      results.push({ product: item.product, cycle: item.cycle, status: "unknown", eol: "unknown", daysRemaining: null, sources });
      continue;
    }

    const match = schedule.find((entry) => String(entry.cycle) === item.cycle);
    if (!match) {
      const numericCycles = schedule
        .map((entry) => Number.parseInt(String(entry.cycle), 10))
        .filter((n) => Number.isFinite(n));
      const cycleNum = Number.parseInt(item.cycle, 10);
      const maxCycle = numericCycles.length ? Math.max(...numericCycles) : Number.NaN;
      const minCycle = numericCycles.length ? Math.min(...numericCycles) : Number.NaN;
      if (Number.isFinite(cycleNum) && Number.isFinite(maxCycle) && cycleNum > maxCycle) {
        warnings.push(`${item.product} ${item.cycle} is newer than endoflife.date's latest cycle (${maxCycle}); treated as supported.`);
        results.push({ product: item.product, cycle: item.cycle, status: "supported", eol: "unknown", daysRemaining: null, sources });
      } else if (Number.isFinite(cycleNum) && Number.isFinite(minCycle) && cycleNum < minCycle) {
        results.push({ product: item.product, cycle: item.cycle, status: "ended", eol: "unknown", daysRemaining: null, sources });
      } else {
        warnings.push(`${item.product} ${item.cycle} was not found in endoflife.date's schedule.`);
        results.push({ product: item.product, cycle: item.cycle, status: "unknown", eol: "unknown", daysRemaining: null, sources });
      }
      continue;
    }

    if (match.eol === true) {
      results.push({ product: item.product, cycle: item.cycle, status: "ended", eol: "ended", daysRemaining: null, sources });
      continue;
    }
    if (match.eol === false) {
      results.push({ product: item.product, cycle: item.cycle, status: "supported", eol: "active", daysRemaining: null, sources });
      continue;
    }

    const eolMs = Date.parse(`${match.eol}T00:00:00Z`);
    const daysRemaining = Math.floor((eolMs - todayMs) / 86_400_000);
    let status = "supported";
    if (daysRemaining <= 0) status = "ended";
    else if (daysRemaining <= warnDays) status = "nearly-ended";

    results.push({ product: item.product, cycle: item.cycle, status, eol: match.eol, daysRemaining, sources });
  }

  results.sort((a, b) => a.product.localeCompare(b.product) || Number(a.cycle) - Number(b.cycle));
  const findings = results.filter((row) => row.status === "ended" || row.status === "nearly-ended");

  return { status: "ok", checkedAt: today, warnDays, results, findings, warnings };
}

function statusLabel(row, warnDays) {
  if (row.status === "ended") return "ended";
  if (row.status === "nearly-ended") return `within ${warnDays} days`;
  return row.status;
}

export function formatIssueBody({ findings, results, checkedAt, warnDays = DEFAULT_WARN_DAYS, runUrl }) {
  const rows = findings.map((row) => {
    const days = row.daysRemaining === null ? "unknown" : String(row.daysRemaining);
    const sources = row.sources.join(", ");
    return `| ${row.product} | ${row.cycle} | ${statusLabel(row, warnDays)} | ${row.eol} | ${days} | ${sources} |`;
  });
  const lines = [
    ISSUE_MARKER,
    "",
    `The weekly runtime support check found ${findings.length} Node.js or Electron version(s) that are ended or within ${warnDays} days of end-of-life.`,
    "",
    "| Runtime | Version | Status | End of life | Days remaining | Where used |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    `Total runtimes checked: ${results.length}. Source: https://endoflife.date`,
    `Checked: ${checkedAt}`,
  ];
  if (runUrl) lines.push(`Run: ${runUrl}`);
  lines.push("", 'Posted by GitHub Actions workflow "Runtime Support Check"');
  return lines.join("\n");
}

/**
 * Keeps at most one open tracking issue when findings exist, closes it when
 * clear, and leaves all issues untouched if endoflife.date was unreachable.
 */
export async function reconcileRuntimeSupportIssue({ report, github, owner, repo, runUrl }) {
  if (!report || report.status !== "ok") {
    return { action: "skipped-unreachable" };
  }
  const openIssues = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "open",
    per_page: 100,
  });
  const existing = openIssues.find(
    (issue) =>
      !issue.pull_request &&
      ((typeof issue.body === "string" && issue.body.includes(ISSUE_MARKER)) || issue.title === ISSUE_TITLE),
  );

  if (report.findings.length > 0) {
    const body = formatIssueBody({
      findings: report.findings,
      results: report.results,
      checkedAt: report.checkedAt,
      warnDays: report.warnDays,
      runUrl,
    });
    if (existing) {
      await github.rest.issues.update({
        owner,
        repo,
        issue_number: existing.number,
        title: ISSUE_TITLE,
        body,
      });
      return { action: "updated", issueNumber: existing.number };
    }
    const created = await github.rest.issues.create({
      owner,
      repo,
      title: ISSUE_TITLE,
      body,
    });
    return { action: "created", issueNumber: created.data.number };
  }

  if (existing) {
    const commentLines = [
      `All tracked Node.js and Electron runtimes are supported with more than ${report.warnDays} days remaining (checked ${report.checkedAt}).`,
    ];
    if (runUrl) commentLines.push(`Run: ${runUrl}`);
    commentLines.push("", 'Posted by GitHub Actions workflow "Runtime Support Check"');
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: existing.number,
      body: commentLines.join("\n"),
    });
    await github.rest.issues.update({
      owner,
      repo,
      issue_number: existing.number,
      state: "closed",
      state_reason: "completed",
    });
    return { action: "closed", issueNumber: existing.number };
  }

  return { action: "none" };
}

function emitWarning(message) {
  if (process.env.GITHUB_ACTIONS) {
    console.log(`::warning::${message.replace(/\r?\n/g, " ")}`);
  } else {
    console.warn(`WARNING: ${message}`);
  }
}

export async function runCheck({
  rootDir = ROOT,
  fetchImpl = fetch,
  today = utcToday(),
  warnDays = DEFAULT_WARN_DAYS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  apiBase = DEFAULT_API_BASE,
  reportPath = "",
} = {}) {
  const { runtimes, parseErrors } = collectRepoRuntimes(rootDir);
  const warnings = parseErrors.map((err) => `Unparseable ${err.product} version "${err.raw}" at ${err.source}`);

  const products = [...new Set(runtimes.map((r) => r.product))].sort();
  const schedules = {};

  try {
    await Promise.all(
      products.map(async (product) => {
        schedules[product] = await fetchSupportSchedule(product, { fetchImpl, timeoutMs, apiBase });
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Could not read support schedules from endoflife.date: ${message}`);
    const report = {
      status: "unreachable",
      checkedAt: today,
      warnDays,
      results: [],
      findings: [],
      warnings,
    };
    if (reportPath) {
      writeFileSync(resolve(reportPath), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    }
    return report;
  }

  const evaluated = evaluateRuntimeSupport({ runtimes, schedules, today, warnDays });
  const report = {
    ...evaluated,
    warnings: [...warnings, ...evaluated.warnings],
  };
  if (reportPath) {
    const resolvedReport = resolve(reportPath);
    writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  return report;
}

function parseCliArgs(argv) {
  const options = {
    reportPath: process.env.RUNTIME_SUPPORT_REPORT_PATH || "",
    warnDays: DEFAULT_WARN_DAYS,
    today: utcToday(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--report" && argv[i + 1]) {
      options.reportPath = argv[++i];
    } else if (arg === "--warn-days" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (!Number.isFinite(parsed) || parsed < 0) throw new Error("Invalid --warn-days value");
      options.warnDays = parsed;
    } else if (arg === "--today" && argv[i + 1]) {
      const value = argv[++i];
      if (!DATE_RE.test(value)) throw new Error("Invalid --today value (expected YYYY-MM-DD)");
      options.today = value;
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    const report = await runCheck(options);
    for (const warning of report.warnings) {
      emitWarning(warning);
    }
    if (report.status === "unreachable") {
      console.log("Runtime support check skipped: endoflife.date was unreachable.");
      process.exit(0);
    }
    for (const row of report.results) {
      const days = row.daysRemaining === null ? "n/a" : `${row.daysRemaining}d`;
      console.log(`${row.product} ${row.cycle}: ${row.status} (eol=${row.eol}, remaining=${days}) [${row.sources.join(", ")}]`);
    }
    console.log(`Checked ${report.results.length} runtime(s); ${report.findings.length} finding(s).`);
    process.exit(0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
