import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { run, type RunOptions } from "./heartbeat-test-harness.ts";

// The full reply, and every write, of a check-in: the record in __snapshots__ was made
// before the heartbeat was divided (#2057). A changed snapshot means a changed answer
// to an installed agent.
const NOW = "2026-12-30T15:00:00.000Z";
const ago = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

const quiet = { trigger_update: false, force_restart: false, force_apply_update: false, force_stop_jobs: false };
const settings = {
  WINDOWS_REPAIR_CODE: null,
  SPACES_CONFIG: { bucket_name: "bucket", region: "region", endpoint: "https://spaces.invalid", public_base_url: "https://public.invalid" },
  DO_SPACES_KEY: "fixture-key",
  DO_SPACES_SECRET: "fixture-secret",
  SCAN_ROOTS: ["/mnt/a", "/mnt/b/"],
  NAS_CONTAINER_MOUNT_ROOT: "/mnt",
  NAS_HOST_PATH: "/host",
  NAS_FILE_ACTIVITY: { url: "https://activity.invalid" },
  POLLING_CONFIG: { batch_size: 7, idle_seconds: 11 },
  AUTO_SCAN_CONFIG: { enabled: true, interval_hours: 3 },
  INGESTION_RULES: { rules: [{ kind: "folder", value: "x" }] },
  STYLE_GUIDE_SCAN_ROOTS: ["/mnt/sg"],
  // December 30, 2026 is a Wednesday (3), 15:00 UTC.
  RESOURCE_GUARD: { default_cpu_shares: 40, schedules: [{ days: [3], start_hour: 14, end_hour: 16, cpu_shares: 90, thumb_concurrency: 5 }] },
  WINDOWS_AGENT_NAS_PASS: "fixture-pass",
  WINDOWS_AGENT_RENDER_CONCURRENCY: "3",
};
const windows = (version: string, minutes = 1, healthy = true) => ({
  agent_type: "windows-render",
  last_heartbeat: ago(minutes),
  metadata: { health: { healthy }, version_info: { version }, ocr_indra: { state: "ready" } },
});
const central: RunOptions["central"] = {
  assignments: [
    { feature_key: "pdf_extraction", primary_model: "meta-direct/a", fallback_model: "z-ai/b" },
    { feature_key: "vision_tagging", primary_model: "vendor/c", fallback_model: "vendor/d", provider_pin: "pin" },
  ],
  pool: [{ provider_endpoint: "openrouter", allowed_model_ids: ["z-ai/b", "vendor/c"] }],
};
const report = {
  counters: { files: 2 },
  last_error: "fixture error",
  health: { healthy: true, nasHealthy: true },
  version_info: { version: "1.0.0", runtime_id: "r" },
  diagnostics: { root: "ok" },
  log_tail: ["a", "b"],
  ocr_indra: { state: "ready" },
};
const requests: Array<[string, Record<string, unknown>]> = [
  ["PDF_TEXT_SAMPLE", { assets: ["fixture"] }],
  ["SNAPSHOT_VERSIONS", { candidates: ["c"] }],
  ["SNAPSHOT_RESTORE", { snapshot: "s", source_path: "p", destination_dir: "d" }],
  ["DIR_BROWSE", { path: "/mnt/a" }],
  ["PATH_TEST", {}],
  ["SCAN", {}],
  ["STYLE_GUIDE_CRAWL", {}],
  ["COMPAT_AUDIT", {}],
  ["COMPAT_AUDIT_PREVIEW", {}],
  ["AI_SENTINEL_SCAN", { batch: ["b"] }],
  ["BLANK_THUMB_CLEANUP", { batch: ["b"] }],
  ["AGENT_UPDATE", { action: "apply", requested_at: ago(1) }],
  ["AGENT_UPDATE", { action: "check", requested_at: ago(1) }],
];
const one: RunOptions = {
  stored: quiet,
  sample: false,
  windowsAgents: [windows("0.17.7")],
  rpcs: { get_sg_nas_password: "fixture-sg", get_render_z_nas_password: "fixture-z", count_pdf_backfill_remaining: 4 },
};

const cases: Array<[string, Record<string, unknown>, Record<string, unknown>, RunOptions]> = [
  ["idle", {}, settings, one],
  ["nothing configured", {}, {}, { stored: quiet, sample: false }],
  ["a full report", report, settings, { ...one, central }],
  ["every one-shot command", {}, { ...settings, WINDOWS_REPAIR_CODE: "fixture-code" }, { ...one, stored: {} }],
  ["a stopped agent", {}, settings, { ...one, stored: { ...quiet, scan_abort: true, force_stop: true }, requests: [["SCAN", {}]] }],
  ["a scan that runs already", {}, { ...settings, SCAN_PROGRESS: { status: "running", updated_at: ago(1) } }, { ...one, requests: [["SCAN", {}]] }],
  ["commands put off", { command_deferral: { nonce: "a".repeat(32), expires_at: Date.parse(NOW) + 60_000 } }, settings, { ...one, stored: {} }],
  ["the nightly crawl waits", {}, { ...settings, STYLE_GUIDE_CRAWL_REQUEST: { status: "pending" } }, one],
  ["the bridge must draw", {}, { ...settings, WINDOWS_RENDER_POLICY: { mode: "fallback_only" } }, one],
  ["no healthy Windows agent", {}, { ...settings, WINDOWS_RENDER_POLICY: { require_windows_healthy: true }, PDF_BACKFILL: { status: "running" } }, {
    ...one,
    windowsAgents: [windows("0.17.7", 1, false), windows("0.17.7", 30)],
  }],
  ["an old Windows agent", {}, { ...settings, PDF_BACKFILL: { status: "running" } }, { ...one, windowsAgents: [windows("0.15.9")] }],
  ["PDF backfill runs", {}, { ...settings, PDF_BACKFILL: { status: "running" }, POPSG_PDF_BACKFILL: { status: "running" } }, one],
  ["PDF re-read runs", {}, { ...settings, PDF_BACKFILL: { status: "running", mode: "indra_rescan" } }, one],
  ["PopSG PDF text runs", {}, { ...settings, POPSG_PDF_BACKFILL: { status: "running" } }, one],
  ["a finished PDF backfill is due", {}, { ...settings, PDF_BACKFILL: { status: "completed", completed_at: ago(90) } }, one],
  ["a finished PopSG run is due", {}, {
    ...settings,
    POPSG_PDF_BACKFILL: { status: "completed", started_at: ago(90) },
    STYLE_GUIDE_CRAWL_PROGRESS: { status: "completed", completed_at: ago(10) },
  }, one],
  ["a used bootstrap token", {}, { ...settings, WINDOWS_BOOTSTRAP_TOKEN: { used: true } }, one],
  ...requests.map(([kind, payload]): [string, Record<string, unknown>, Record<string, unknown>, RunOptions] => [
    `request ${kind}${payload.action ? ` ${payload.action}` : ""}`,
    {},
    settings,
    { ...one, requests: [[kind, payload]] },
  ]),
];

/** Every value by its path, so that an added, lost or changed field is one line. */
function flat(value: unknown, path = ""): Record<string, string> {
  if (!value || typeof value !== "object" || Object.keys(value).length === 0) return { [path]: JSON.stringify(value) ?? "undefined" };
  return Object.assign({}, ...Object.entries(value).map(([key, inner]) => flat(inner, path ? `${path}.${key}` : key)));
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
  for (const method of ["log", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(["bridge", "windows-render"])("heartbeat reply is unchanged: %s", (agentType) => {
  it.each(cases)("%s", async (name, body, config, options) => {
    const idle = flat(await run({}, agentType, settings, one));
    const answer = flat(await run(body, agentType, config, options));
    // The idle check-in in full, and of every other one only what differs from it.
    const changed = Object.keys({ ...idle, ...answer }).filter((key) => name === "idle" || idle[key] !== answer[key]);
    expect(changed.map((key) => `${key} = ${answer[key] ?? "(gone)"}`).join("\n")).toMatchSnapshot();
  });
});
