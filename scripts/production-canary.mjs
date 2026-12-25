import { writeFile } from "node:fs/promises";
import { typedSearchCheck } from "./lib/typed-search-check.mjs";

const EXPECTED_URL = "https://qsllyeztdwjgirsysgai.supabase.co";
const REPORT_PATH = process.env.CANARY_REPORT_PATH || "production-canary-report.json";
const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const failures = [];
const checks = [];
const warmups = [];

function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (!ok) failures.push(`${name}: ${detail}`);
}

async function request(name, target, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(target, { ...options, signal: controller.signal });
    record(name, response.ok, `HTTP ${response.status}`);
    return response;
  } catch (error) {
    record(name, false, error instanceof Error ? error.message : String(error));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function rest(path) {
  const response = await request(`database ${path.split("?")[0]}`, `${url}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!response?.ok) return null;
  try { return await response.json(); } catch { return null; }
}

if (url !== EXPECTED_URL || !key) {
  record("production target", false, "expected production Supabase URL and injected service-role key");
} else {
  record("production target", true, "Virginia production project");
  // Search keepalive (#1196): the first typed search after an idle stretch pays a
  // database buffer-cache miss (search RPC cold 2-10x its warm cost) plus a
  // cold-isolate spelling load — 2.7-6.3 s measured versus 1.1-2.0 s warm. These
  // runs keep the dam-search-ai isolates and the Postgres search working set warm.
  // Slowness never fails the canary: a slow warmup is the very cost being hidden,
  // and only its timing is reported. But if every warmup fails (no answer or
  // 5xx), typed search is down and the canary fails (#2190). See the check below.
  for (const query of ["frame", "canvas", "print"]) {
    const started = Date.now();
    try {
      const response = await fetch(`${url}/functions/v1/dam-search-ai`, {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "search", query, limit: 50, offset: 0,
          filters: {}, min_rank: 0, document_types: ["style_group"],
        }),
        signal: AbortSignal.timeout(30_000),
      });
      await response.text();
      warmups.push({ query, status: response.status, ms: Date.now() - started });
    } catch (error) {
      warmups.push({ query, error: error instanceof Error ? error.message : String(error), ms: Date.now() - started });
    }
  }
  const typedSearch = typedSearchCheck(warmups);
  record("typed search", typedSearch.ok, typedSearch.detail);
  await request("DAM frontend", "https://dam.designflow.app/");
  await request("PopSG frontend", "https://sg.designflow.app/");

  for (const [label, path] of [
    ["active assets", "assets?select=id&is_deleted=eq.false&limit=1"],
    ["style groups", "style_groups?select=id&limit=1"],
    ["active PopSG files", "style_guide_files?select=id&is_active=eq.true&limit=1"],
  ]) {
    const rows = await rest(path);
    record(label, Array.isArray(rows) && rows.length > 0, "expected at least one production row");
  }

  const agents = await rest("agent_registrations?select=agent_type,last_heartbeat&agent_type=in.(bridge,windows-render)");
  const now = Date.now();
  for (const type of ["bridge", "windows-render"]) {
    const newest = (agents || []).filter((row) => row.agent_type === type)
      .map((row) => Date.parse(row.last_heartbeat)).filter(Number.isFinite).sort((a, b) => b - a)[0];
    const ageMinutes = newest ? Math.round((now - newest) / 60_000) : null;
    record(`${type} heartbeat`, newest && now - newest <= 10 * 60_000, ageMinutes === null ? "missing" : `${ageMinutes} minutes old`);
  }

  const workerRows = await rest("admin_config?select=value,updated_at&key=eq.WORKER_HEARTBEAT");
  const workerAt = workerRows?.[0] ? Date.parse(workerRows[0].updated_at) : NaN;
  record("Railway worker heartbeat", Number.isFinite(workerAt) && now - workerAt <= 5 * 60_000,
    Number.isFinite(workerAt) ? `${Math.round((now - workerAt) / 60_000)} minutes old` : "missing");

  // Picture/search indexing worker (GPU poller). It heartbeats every 30 s and must
  // always be up: it also answers uploaded-picture searches. It went silent for
  // 3.5 days in November 2026 with no alarm (#804).
  const embedResponse = await request("database rpc/image_embed_status", `${url}/rest/v1/rpc/image_embed_status`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: "{}",
  });
  let embedStatus = null;
  if (embedResponse?.ok) { try { embedStatus = await embedResponse.json(); } catch { embedStatus = null; } }
  record("picture indexing worker heartbeat", embedStatus?.workers_fresh === true,
    embedStatus ? `fresh=${embedStatus.workers_fresh}, pending=${embedStatus.pending}` : "status unavailable");

  // Text-meaning indexing lane (#1037). get_search_embedding_health() marks the
  // dam_text corpus stale when documents are pending and no text vector has been
  // written for 120 minutes, i.e. the lane on edge-dev has stopped draining.
  const healthResponse = await request("database rpc/get_search_embedding_health",
    `${url}/rest/v1/rpc/get_search_embedding_health`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: "{}",
    });
  let healthRows = null;
  if (healthResponse?.ok) { try { healthRows = await healthResponse.json(); } catch { healthRows = null; } }
  const textLane = Array.isArray(healthRows) ? healthRows.find((row) => row.corpus === "dam_text") : null;
  record("text-meaning indexing lane", Boolean(textLane) && textLane.stale !== true,
    textLane ? `stale=${textLane.stale}, pending=${textLane.pending}, errored=${textLane.errored}, ` +
      `minutes_since_last_write=${textLane.minutes_since_last_write}` : "dam_text health row unavailable");

  const operationRows =await rest("admin_config?select=value&key=eq.BULK_OPERATIONS");
  const operations = operationRows?.[0]?.value || {};
  const recentFailures = Object.entries(operations).filter(([, state]) => {
    const updated = Date.parse(state?.updated_at || "");
    return ["failed", "interrupted"].includes(state?.status) && state?.interruption_reason_code !== "user_stop" &&
      Number.isFinite(updated) && now - updated <= 20 * 60_000;
  }).map(([name, state]) => `${name} (${state.interruption_reason_code || state.status})`);
  record("recent background failures", recentFailures.length === 0,
    recentFailures.length ? recentFailures.join(", ") : "none in the last 20 minutes");
}

const report = { ok: failures.length === 0, checked_at: new Date().toISOString(), failures, checks, warmups };
await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
console.log(report.ok ? "Production canary passed" : `Production canary failed: ${failures.join("; ")}`);
if (!report.ok) process.exitCode = 1;
