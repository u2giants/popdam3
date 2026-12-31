import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { FailingDb } from "./failing-db-harness.ts";
import { INSTALLED_AGENTS, type InstalledAgent } from "./installed-agent-examples.ts";

// The agent versions in use against the real agent-api router (#2108). A failure here means
// a server change would break an agent that is running now.
type Json = Record<string, unknown>;
const state = vi.hoisted(() => ({ db: null as unknown as FailingDb, handler: null as unknown as (req: Request) => Promise<Response> }));
vi.mock("./http-server.ts", () => ({ serve: (handler: (req: Request) => Promise<Response>) => (state.handler = handler) }));
vi.mock("./service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("./supabase-js.ts", () => ({ createClient: () => state.db.client }));

const NOW = "2026-06-01T12:00:00.000Z";
const DATE = "2026-05-01T06:00:00.000Z";
const KEY = "synthetic-agent-key";
const SEAL = "b".repeat(64);

/** A provider key as Central Admin stores it. */
function sealed(provider_id: string, plain: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(SEAL, "hex"), iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return {
    provider_id,
    ciphertext_b64: ciphertext.toString("base64"),
    iv_b64: iv.toString("base64"),
    auth_tag_b64: cipher.getAuthTag().toString("base64"),
  };
}

const SETTINGS: Json = {
  SPACES_CONFIG: { bucket_name: "synthetic-bucket", region: "test1", endpoint: "https://spaces.example.test" },
  DO_SPACES_KEY: "synthetic-key",
  DO_SPACES_SECRET: "synthetic-value",
  NAS_CONTAINER_MOUNT_ROOT: "/mnt/test",
  NAS_HOST_PATH: "/host/test",
  SCAN_ROOTS: ["/mnt/test/art"],
  SCAN_MIN_DATE: "2020-01-01",
  INGESTION_RULES: { rules: [{ id: "rule-1" }] },
  RESOURCE_GUARD: { batch_size: 25, default_thumb_concurrency: 3 },
  AUTO_SCAN_CONFIG: { enabled: true, interval_hours: 4 },
  WINDOWS_RENDER_MODE: "primary",
  WINDOWS_RENDER_POLICY: {
    mode: "shared",
    shared_percent: 50,
    shared_types: ["psd", "ai", "pdf"],
    shared_min_mb: 10,
    require_windows_healthy: true,
    max_pending_jobs: 20,
    final_fallback_on_local_failure: true,
  },
  STYLE_GUIDE_SCAN_ROOTS: ["/mnt/test/guides"],
  STYLE_GUIDE_CRAWL_REQUEST: { status: "pending", requested_at: NOW },
  NAS_FILE_ACTIVITY: { url: "https://activity.example.test", token: "synthetic" },
  OPENAI_ROUTE: "openrouter",
  WINDOWS_AGENT_NAS_HOST: "nas.example.test",
  WINDOWS_AGENT_NAS_SHARE: "art",
  WINDOWS_AGENT_NAS_USER: "synthetic-user",
  WINDOWS_AGENT_NAS_MOUNT_PATH: "Z:",
  WINDOWS_AGENT_SG_NAS_HOST: "guides.example.test",
  WINDOWS_AGENT_SG_NAS_SHARE: "guides",
  WINDOWS_AGENT_SG_NAS_MOUNT_PATH: "Y:",
  WINDOWS_AGENT_SG_NAS_USER: "synthetic-guide-user",
  WINDOWS_AGENT_RENDER_CONCURRENCY: "2",
  WINDOWS_REPAIR_CODE: "synthetic-code",
  WINDOWS_LATEST_BUILD: {
    version: "0.18.0.1",
    download_url: "https://example.test/agent.zip",
    checksum_sha256: "c".repeat(64),
    runtime_id: "runtime-1",
  },
};

const known = (id: string, name: string, more: Json) => ({
  id,
  relative_path: `art/${name}`,
  filename: name,
  file_type: "ai",
  file_size: 1,
  created_at: DATE,
  modified_at: DATE,
  last_seen_at: DATE,
  is_deleted: false,
  hires_url: "https://example.test/large.jpg",
  width: 800,
  height: 600,
  ...more,
});

/** One file, one waiting job of each kind and one crawl, for either agent. */
function world(agent: InstalledAgent["agent"]): FailingDb {
  const registration = (id: string, agent_type: string, key: string, metadata: Json) => ({
    id,
    agent_name: "Synthetic",
    agent_type,
    agent_key_hash: crypto.createHash("sha256").update(key).digest("hex"),
    last_heartbeat: NOW,
    metadata,
  });
  const orders = { trigger_update: true, force_apply_update: true, force_restart: true, force_stop_jobs: true };
  const db = new FailingDb({
    agent_registrations: [
      registration("agent-1", agent, KEY, agent === "bridge" ? {} : orders),
      ...(agent === "bridge"
        ? [registration("agent-2", "windows-render", "other-key", { health: { healthy: true }, version_info: { version: "0.17.7.279" } })]
        : []),
    ],
    admin_config: Object.entries(SETTINGS).map(([key, value]) => ({ key, value })),
    assets: [{
      ...known("asset-1", " Sheet A.ai", { thumbnail_url: "https://example.test/old.jpg", quick_hash: "hash-1" }),
      relative_path: "Decor/Synthetic/ Sheet A.ai",
      file_size: 10,
      quick_hash_version: 1,
      nas_volume: "volume-1",
      nas_ino: "123456",
      content_sha256: "sha-1",
      style_group_id: null,
      file_missing_at: null,
    }],
    render_queue: [{ id: "job-1", asset_id: "asset-1", status: "claimed", attempts: 1, claimed_at: NOW }],
    style_guide_files: [{ id: "guide-1", relative_path: "licensor/property/Guide One/page 1.pdf", file_extension: "pdf", filename: "page 1.pdf" }],
    style_guide_render_queue: [{ id: "sg-job-1", style_guide_file_id: "guide-1", status: "claimed", attempts: 1 }],
    tiff_optimization_queue: [{
      id: "tiff-1",
      status: "processing",
      claimed_by: "agent-1",
      relative_path: "Decor/Synthetic/Sheet B.tif",
      file_created_at: DATE,
      mode: "test",
    }],
    style_guide_pdf_text: [{
      style_guide_file_id: "guide-1",
      "style_guide_files.is_active": true,
      status: "extracted",
      relative_path: "licensor/property/Guide One/page 1.pdf",
      content_identity: "guide-hash-1",
      extracted_text: "Synthetic cover",
      extraction_method: "ocr_text",
      page_count: 12,
    }],
    style_guide_crawl_runs: [{ id: "run-1", roots_scanned: ["/mnt/test/guides"], reconcile_requested_at: null }],
  });
  Object.assign(db.rpcs, {
    agent_registrations_apply_metadata: ({ p_agent_id, p_set }: Json) =>
      Object.assign(db.rows("agent_registrations").find((row) => row.id === p_agent_id)!.metadata as Json, p_set),
    get_sg_nas_password: () => "synthetic-guide-value",
    get_render_z_nas_password: () => "synthetic-value",
    claim_render_jobs: () => db.rows("render_queue"),
    claim_tiff_jobs: () => db.rows("tiff_optimization_queue"),
    claim_style_guide_pdf_text: () => db.rows("style_guide_pdf_text").filter((row) => row.status === "pending"),
    claim_sg_render_jobs: () => db.rows("style_guide_render_queue"),
    upsert_style_guide_crawl_files: () => [{ id: "00000000-0000-4000-8000-000000000001" }],
    count_style_guide_crawl_seen: () => 1,
    get_app_ai_runtime_config: () => ({
      keys: [sealed("openai", "synthetic-openai"), sealed("straitly", "synthetic-straitly")],
      assignments: [
        { feature_key: "pdf_extraction", primary_model: "openai/synthetic-1", fallback_model: "openai/synthetic-2" },
        { feature_key: "pdf_sample_vision", primary_model: "openai/synthetic-1" },
      ],
      pool: [{ provider_endpoint: "openrouter", allowed_model_ids: ["openai/synthetic-1", "openai/synthetic-2"] }],
    }),
  });
  // The AI settings are read from another part of the database.
  Object.assign(db.client, { schema: () => ({ from: db.client.from, rpc: db.client.rpc }) });
  return db;
}

async function send(action: string, body: Json) {
  const response = await state.handler(
    new Request("https://example.test/functions/v1/agent-api", {
      method: "POST",
      headers: { "x-agent-key": KEY },
      body: JSON.stringify({ action, ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => undefined } });
  await import("../agent-api/index.ts");
}, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  vi.stubGlobal("Deno", { env: { get: (name: string) => (name === "AI_KEY_ENCRYPTION_SECRET" ? SEAL : undefined) } });
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(INSTALLED_AGENTS)("$agent $version", ({ agent, messages }) => {
  it.each(Object.entries(messages))("%s: is accepted and gets every field it reads", async (name, { action, send: message, reads }) => {
    const db = state.db = world(agent);
    // Each message runs in isolation. The bridge already claimed run-1 before reporting it.
    if (action === "complete-style-guide-crawl") {
      db.rows("agent_requests").push({
        id: "crawl-1",
        kind: "STYLE_GUIDE_CRAWL",
        status: "taken",
        taken_by: "agent-1",
        tries: 1,
        progress: { run_id: "run-1" },
        lease_ends_at: new Date(Date.now() + 600_000).toISOString(),
      });
    }
    if (action === "claim-style-guide-pdf-text") db.rows("admin_config").push({ key: "POPSG_PDF_BACKFILL", value: { status: "running" } });
    if (action === "check-changed") {
      db.tables.assets = [
        known("asset-2", "edited.ai", { quick_hash: "hash-edited", thumbnail_url: "https://example.test/e.jpg" }),
        known("asset-3", "same.ai", { quick_hash: "hash-same", thumbnail_url: "https://example.test/s.jpg" }),
        known("asset-4", "no-picture.ai", { quick_hash: "hash-none", thumbnail_url: null, thumbnail_error: "no_pdf_compat" }),
        known("asset-5", "no-large-picture.ai", {
          quick_hash: "hash-small",
          thumbnail_url: "https://example.test/n.jpg",
          hires_url: null,
          content_sha256: "sha-5",
        }),
      ];
    }
    const answer = await send(action, message);
    expect(answer, name).toMatchObject({ status: 200, body: { ...reads, ok: true } });
  });
});

describe("what the installed agents send is saved", () => {
  const example = (agent: InstalledAgent["agent"], name: string) =>
    INSTALLED_AGENTS.filter((a) => a.agent === agent).map((a) => [a.version, a.messages[name]] as const);

  it.each(example("bridge", "take in a new file"))("bridge %s: a new file keeps its exact name and place", async (_version, { action, send: message }) => {
    const db = state.db = world("bridge");
    await send(action, message);
    const { relative_path, filename, thumbnail_url, hires_url, quick_hash, nas_ino } = message;
    expect(db.rows("assets")[1]).toMatchObject({ relative_path, filename, thumbnail_url, hires_url, quick_hash, nas_ino });
  });

  it.each(example("bridge", "take in a file again without its full hash"))(
    "bridge %s: a full hash left out stays stored",
    async (_version, { action, send: message }) => {
      const db = state.db = world("bridge");
      await send(action, message);
      expect(db.rows("assets")[0].content_sha256).toBe("sha-1");
    },
  );

  it.each(example("windows-render", "finish a thumbnail"))("windows %s: a finished thumbnail", async (_version, { action, send: message }) => {
    const db = state.db = world("windows-render");
    await send(action, message);
    expect(db.rows("render_queue")[0].status).toBe("completed");
    expect(String(db.rows("assets")[0].thumbnail_url)).toContain(message.thumbnail_url);
    expect(String(db.rows("assets")[0].hires_url)).toContain(message.hires_url);
  });

  it.each(INSTALLED_AGENTS)("$agent $version: its version", async ({ agent, version, messages }) => {
    const db = state.db = world(agent);
    const { action, send: message } = messages["check-in"];
    expect(message.version_info).toMatchObject({ version });
    await send(action, message);
    expect(db.rows("agent_registrations")[0].metadata).toMatchObject({ version_info: { version } });
  });
});
