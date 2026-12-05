#!/usr/bin/env node
// Re-runs the judged search test against live PopDAM and PopSG search as the viewer tester.
// Cheap: about 100 searches, one at a time, no AI tagging or paid model calls.
// Env: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SEARCH_EVAL_EMAIL, SEARCH_EVAL_PASSWORD
// Options: --cases <file> (instead of the database copy), --raw <file> (full hit ids, private;
// never commit it), --report <file> (aggregate only, safe to share), --label <text>.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { searchPopSG } from "./popsg-search.mjs";
import { scoreSearch, summarize, trustWarning } from "./score.mjs";
import { createViewerSession, ViewerAuthenticationError } from "./viewer-session.mjs";

const SET_KEY = "SEARCH_EVAL_SET_V1";
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const need = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
};
const url = need("SUPABASE_URL").replace(/\/$/, "");
const key = need("SUPABASE_PUBLISHABLE_KEY");

async function post(path, body, token, timeoutMs = 30_000) {
  const res = await fetch(`${url}${path}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return JSON.parse(text);
}

const getToken = createViewerSession({
  authenticate: () => post("/auth/v1/token?grant_type=password", {
    email: need("SEARCH_EVAL_EMAIL"),
    password: need("SEARCH_EVAL_PASSWORD"),
  }),
});

async function viewerPost(path, body, timeoutMs) {
  return post(path, body, await getToken(), timeoutMs);
}

async function loadSet() {
  const file = arg("cases");
  if (file) return JSON.parse(readFileSync(file, "utf8"));
  const res = await fetch(`${url}/rest/v1/admin_config?key=eq.${SET_KEY}&select=value`, {
    headers: { apikey: key, Authorization: `Bearer ${await getToken()}` },
    signal: AbortSignal.timeout(30_000),
  });
  const rows = await res.json();
  if (!res.ok || !rows[0]) throw new Error(`Could not read ${SET_KEY}`);
  return rows[0].value;
}

async function timed(fn) {
  const started = Date.now();
  try {
    return { ...(await fn()), ms: Date.now() - started, error: null };
  } catch (error) {
    return { hits: [], total: 0, ms: Date.now() - started, error: String(error?.message ?? error) };
  }
}

const damSearch = (query) => timed(async () => {
  const data = await viewerPost("/functions/v1/dam-search-ai", {
    // Same as the library page with its filter sidebar closed (the default): no facets (#1430).
    action: "search", query, limit: 50, offset: 0, filters: {}, min_rank: 0, document_types: ["style_group"], include_facets: false,
  }, 45_000);
  return { hits: data.results.map((r) => r.entity_id), total: data.total_count, semantic: data.semantic ?? null, corrected_query: data.corrected_query ?? null };
});

// Kept only in the private --raw file, to judge results that are not judged yet.
const sgDetail = (r) => ({
  licensor: r.licensor_name,
  property: r.property_folder,
  guide: r.style_guide_name,
  path: r.relative_path ?? null,
  thumbnail: r.thumbnail_url ?? null,
  tags: r.tag_names ?? [],
});

const sgSearch = (query, mode) => timed(async () => {
  const { data, semantic } = await searchPopSG((_, path, body) => viewerPost(path, body, 45_000), query, mode);
  const results = data.results ?? [];
  const hits = results.map((r) => (mode === "guides" ? r.guide_key : r.style_guide_file_id));
  return { hits, total: data.total ?? hits.length, details: results.map(sgDetail), semantic };
});

const set = await loadSet();
const rows = { dam: [], sg_guides: [], sg_files: [] };
const checkpoint = arg("checkpoint");
const setHash = createHash("sha256").update(JSON.stringify(set)).digest("hex");
const identity = { set_hash: setHash, target: url, phase: arg("phase"), run_id: arg("run-id"), source_head: arg("source-head"), label: arg("label") };
if (checkpoint && (!identity.phase || !identity.run_id || !identity.source_head || !identity.label)) {
  throw new Error("Checkpoint requires --phase, --run-id, --source-head and --label");
}
const saved = checkpoint && existsSync(checkpoint) ? JSON.parse(readFileSync(checkpoint, "utf8")) : null;
if (saved && saved.set_hash !== setHash) throw new Error("Checkpoint belongs to a different judged set");
if (saved && JSON.stringify(saved.identity) !== JSON.stringify(identity)) throw new Error("Checkpoint belongs to a different evaluation identity");
const startedAt = saved?.started_at ?? new Date().toISOString();
const raw = saved?.raw ?? {};
const persist = () => {
  if (checkpoint) {
    const temporary = `${checkpoint}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify({ set_hash: setHash, identity, started_at: startedAt, raw }), { mode: 0o600, flag: "wx" });
    renameSync(temporary, checkpoint);
  }
};
// Warm the edge-function isolates so cold starts don't inflate the first
// few timed searches. Five short queries are enough to load modules and
// the spelling vocabulary on each active isolate.
const engines = Object.keys(rows);
const pending = set.cases.some(testCase => engines.some(engine => testCase[engine] && !raw[testCase.id]?.[engine]));
if (pending) {
  for (const warm of ["a", "b", "c", "d", "e"]) {
    await damSearch(`warmup ${warm}`).catch(() => {});
  }
}
for (const testCase of set.cases) {
  raw[testCase.id] ??= {};
  const runs = raw[testCase.id];
  if (testCase.dam && !runs.dam) { runs.dam = await damSearch(testCase.query); persist(); }
  if (testCase.sg_guides && !runs.sg_guides) { runs.sg_guides = await sgSearch(testCase.query, "guides"); persist(); }
  if (testCase.sg_files && !runs.sg_files) { runs.sg_files = await sgSearch(testCase.query, "files"); persist(); }
  for (const [engine, run] of Object.entries(runs)) {
    raw[testCase.id][engine] = run;
    rows[engine].push(scoreSearch(testCase, testCase[engine], run.hits, { ...run, engine }));
  }
}

const report = { identity, started_at: startedAt, set_hash: setHash, label: arg("label"), set_version: set.version, checked_at: new Date().toISOString(), engines: {} };
for (const [engine, engineRows] of Object.entries(rows)) {
  if (!engineRows.length) continue;
  const summary = summarize(engineRows);
  report.engines[engine] = {
    ...summary,
    errors_by_type: engineRows.reduce((counts, row) => {
      if (row.error) counts[row.error] = (counts[row.error] ?? 0) + 1;
      return counts;
    }, {}),
    warning: trustWarning(summary),
    failed_case_ids: engineRows.filter((r) => !r.pass).map((r) => r.id),
  };
}
if (arg("raw")) writeFileSync(arg("raw"), JSON.stringify({ raw, rows }, null, 1));
if (arg("report")) writeFileSync(arg("report"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
