#!/usr/bin/env node
/**
 * Weekly report: which HANDOFF.d/ files point at a CLOSED issue.
 *
 * The third and last check of the handoff contract (issue #658). It exists for
 * the one gap the two pull-request rules cannot close: a session that dies
 * mid-run never comes back to retire its file, so nothing ever fires.
 *
 * It REPORTS. It never blocks anybody's pull request, and it never deletes a
 * file. Both of those would put the cost back on whoever shows up next, which is
 * exactly the failure the owner ruled against on 2026-08-13. Instead it names
 * the owner recorded in each stale file, so the ask lands on the session that
 * created it rather than on a stranger.
 *
 * It maintains ONE issue and edits it in place. A weekly job that opens a fresh
 * issue every Monday is a job everybody mutes by March.
 *
 *   node scripts/report-stale-handoffs.mjs            # print, exit 0
 *   node scripts/report-stale-handoffs.mjs --publish  # also sync the tracking issue
 */

import { runGitHubCommand } from "./lib/github-transport.mjs";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveRepositoryIdentity } from './lib/repository-identity.mjs';
import { HANDOFF_DIR, parseFrontMatter } from "./check-handoff-contract.mjs";

export const TRACKING_TITLE = "HANDOFF.d hygiene — files whose issue is already closed";
const TRACKING_LABEL = "db-work";
// Rolling reports that LIST handoff files. Listing a file is not citing it for context:
// counted as citations, they held every listed file as "do not retire" for good (#5993).
const LISTING_TITLES = new Set([TRACKING_TITLE, "Documentation health"]);

/** Build the report body. Pure, so the wording is testable. */
export function renderReport({ stale, cited = [], unlabelled, total, generatedAt }) {
  const lines = [
    "_Maintained automatically by `scripts/report-stale-handoffs.mjs`. This issue is edited in place, never duplicated._",
    "",
    `**${total} handoff file(s) in \`HANDOFF.d/\`. There is no limit on that number** — concurrent`,
    "workstreams across the five applications sharing this database legitimately produce many files.",
    "The only thing tracked here is files whose work is already **finished**.",
    "",
  ];

  if (stale.length === 0 && cited.length === 0 && unlabelled.length === 0) {
    lines.push("✅ **Nothing stale.** Every handoff file points at an open issue.", "");
  }

  if (stale.length > 0) {
    lines.push(
      `### ${stale.length} file(s) whose issue is CLOSED and which nothing open still cites`,
      "",
      "The owner named below is the session that created the file. If that session is gone, any",
      "explicitly authorized successor may retire the file — but say so in the pull request rather than deleting it silently.",
      "",
      "| File | Issue | Owner |",
      "|---|---|---|",
      ...stale.map((s) => `| \`${s.path}\` | #${s.issue} (closed) | \`${s.owner ?? "unknown"}\` |`),
      "",
    );
  }

  if (cited.length > 0) {
    lines.push(
      `### ⚠️ ${cited.length} file(s) whose issue is closed but which OPEN issues still cite`,
      "",
      "**Do NOT retire these.** Their own issue is finished, but the open issues listed below point at",
      "them for full context, so deleting the file would strand live work. Retire one only after the",
      "issues citing it are closed, or after their context has been moved somewhere that survives.",
      "",
      "| File | Its issue | Still cited by |",
      "|---|---|---|",
      ...cited.map(
        (c) => `| \`${c.path}\` | #${c.issue} (closed) | ${c.citedBy.map((n) => `#${n}`).join(", ")} |`,
      ),
      "",
    );
  }

  if (unlabelled.length > 0) {
    lines.push(
      `### ${unlabelled.length} file(s) with no machine-readable contract`,
      "",
      "These predate the frontmatter contract, or their block is malformed. Nothing can tell whether",
      "they are finished without reading them. Add the block, or retire the file.",
      "",
      ...unlabelled.map((p) => `- \`${p}\``),
      "",
    );
  }

  lines.push(`_Last checked: ${generatedAt}._`);
  return lines.join("\n");
}

/**
 * Classify every handoff file. `issueState` and `citedByOpenIssues` are injected so tests
 * stay offline.
 *
 * A file whose own issue is closed is NOT automatically retirable. On 2026-08-19 this
 * report nominated `2026-08-19T0050Z-al8960ofc-claude-orchestrator-closeout.md` for
 * retirement because its index issue #1205 was closed — while SEVEN open issues (#1199
 * through #1211) cited that exact file for their full context. Deleting it would have
 * stranded all seven. A hygiene job that tells you to delete live context is worse than
 * no hygiene job, so cited files get their own section that says "do not retire".
 *
 * `citedByOpenIssues(path)` returns the open issue numbers whose body mentions the file.
 * It defaults to "nothing cites it", which keeps the old behaviour for any caller that
 * has no way to ask GitHub — deliberately the LOUD default, since the alternative
 * (assume everything is cited) would silence the report entirely.
 */
export function classify(files, issueState, citedByOpenIssues = () => []) {
  const stale = [];
  const cited = [];
  const unlabelled = [];
  for (const { path, text } of files) {
    const parsed = parseFrontMatter(text);
    const issue = parsed.ok ? Number(parsed.data.issue) : NaN;
    if (!Number.isInteger(issue)) {
      unlabelled.push(path);
      continue;
    }
    if (issueState(issue) !== "CLOSED") continue;

    const owner = parsed.ok ? parsed.data.owner : undefined;
    const citedBy = citedByOpenIssues(path).filter((n) => n !== issue);
    if (citedBy.length > 0) cited.push({ path, issue, owner, citedBy });
    else stale.push({ path, issue, owner });
  }
  return { stale, cited, unlabelled, total: files.length };
}

/** Open issues whose body cites the file, ignoring the rolling reports that only list it. */
export function citingIssues(openIssues, path) {
  const base = path.split("/").pop();
  return openIssues.filter((i) => !LISTING_TITLES.has(i.title) && (i.body ?? "").includes(base)).map((i) => i.number);
}

// --------------------------------------------------------------------------

// Issue #2342: these were shell STRINGS through execSync. They are argv arrays
// through the one shared transport now, which also removes the quoting hazard in
// the --comment and --title values below.
function gh(args, opts = {}) {
  return runGitHubCommand(args, opts).trim();
}

function main() {
  const repo = resolveRepositoryIdentity({ explicit: process.env.HANDOFF_REPO });
  const publish = process.argv.includes("--publish");

  const files = readdirSync(HANDOFF_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => ({ path: `${HANDOFF_DIR}/${f}`, text: readFileSync(`${HANDOFF_DIR}/${f}`, "utf8") }));

  const cache = new Map();
  const issueState = (n) => {
    if (!cache.has(n)) {
      // A number that does not resolve is treated as OPEN on purpose: this job
      // must never nominate a file for retirement on the strength of a failed
      // API call. The pull-request guard is where a bad number fails loudly.
      let state = "OPEN";
      try {
        state = gh(["issue", "view", String(n), "--repo", repo, "--json", "state", "-q", ".state"]).toUpperCase();
      } catch {
        console.error(`::warning::issue #${n} could not be read; treating it as OPEN for this report.`);
      }
      cache.set(n, state);
    }
    return cache.get(n);
  };

  // Which OPEN issues cite a handoff file? Fetched ONCE for the whole repo rather than
  // per file, so this adds a single API call. Matching is on the basename, because issues
  // cite these files both with and without the `HANDOFF.d/` prefix.
  let openIssues = [];
  try {
    openIssues = JSON.parse(
      gh(["issue", "list", "--repo", repo, "--state", "open", "--limit", "500", "--json", "number,title,body"]),
    );
  } catch {
    console.error(
      "::warning::open issues could not be read; every closed-issue file will be reported as retirable. " +
        "Check each one for citations by hand before deleting it.",
    );
  }
  const citedByOpenIssues = (path) => citingIssues(openIssues, path);

  const result = classify(files, issueState, citedByOpenIssues);
  const body = renderReport({ ...result, generatedAt: new Date().toISOString() });
  console.log(body);

  if (!publish) return;

  const existing = JSON.parse(
    gh(["issue", "list", "--repo", repo, "--state", "open", "--label", TRACKING_LABEL, "--limit", "200", "--json", "number,title"]),
  ).find((i) => i.title === TRACKING_TITLE);

  if (result.stale.length === 0 && result.cited.length === 0 && result.unlabelled.length === 0) {
    if (existing) {
      gh(["issue", "close", String(existing.number), "--repo", repo, "--comment", "Nothing stale — every handoff file points at an open issue."]);
      console.log(`Closed tracking issue #${existing.number}: nothing stale.`);
    }
    return;
  }

  if (existing) {
    gh(["issue", "edit", String(existing.number), "--repo", repo, "--body-file", "-"], { input: body });
    console.log(`Updated tracking issue #${existing.number}.`);
  } else {
    gh(["issue", "create", "--repo", repo, "--label", TRACKING_LABEL, "--title", TRACKING_TITLE, "--body-file", "-"], { input: body });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
