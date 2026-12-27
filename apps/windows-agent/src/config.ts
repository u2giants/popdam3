/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Windows Render Agent configuration — loaded from environment variables.
 * Supports pairing code flow: agent key is persisted to %ProgramData%\PopDAM\agent-config.json
 * after initial pairing, then loaded automatically on subsequent starts.
 */

const envPath = require("path").join(
  require("path").dirname(process.execPath),
  ".env"
);
require("dotenv").config({ path: envPath });

console.log("[config] Loading .env from:", envPath);
console.log("[config] SUPABASE_URL loaded:", !!process.env.SUPABASE_URL);
console.log("[config] POPDAM_PAIRING_CODE loaded:", !!process.env.POPDAM_PAIRING_CODE);

import { readFileSync } from "node:fs";
import path from "node:path";
import { readInstalledRuntimeId } from "./runtime-id";
import { createEnvironmentReader } from "./common/env.js";

// ── Persistent config paths ──
// POPDAM_DATA_FILE names the file; otherwise the default below.
const PROGRAM_DATA = process.env.ProgramData || "C:\\ProgramData";
const AGENT_CONFIG_DIR = path.join(PROGRAM_DATA, "PopDAM");
const AGENT_CONFIG_PATH = process.env.POPDAM_DATA_FILE
  ? process.env.POPDAM_DATA_FILE
  : path.join(AGENT_CONFIG_DIR, "agent-config.json");
const LEGACY_KEY_PATH = path.join(path.dirname(process.execPath), "agent-key.cfg");

// ── Load persisted agent config/key ──
try {
  const raw = readFileSync(AGENT_CONFIG_PATH, "utf-8");
  const saved = JSON.parse(raw);

  // Auth identity
  if (saved.agent_key && !process.env.AGENT_KEY) {
    process.env.AGENT_KEY = saved.agent_key;
  }
  if (saved.agent_id) {
    process.env._SAVED_AGENT_ID = saved.agent_id;
  }

  // Server URL fallback (helps when .env is missing on some installs)
  if (saved.server_url && !process.env.POPDAM_SERVER_URL && !process.env.SUPABASE_URL) {
    process.env.POPDAM_SERVER_URL = saved.server_url;
  }

  // Pairing fallback (single-use, but useful on first boot after reinstall)
  if (saved.pairing_code && !process.env.POPDAM_PAIRING_CODE && !process.env.PAIRING_CODE && !process.env.BOOTSTRAP_TOKEN) {
    process.env.POPDAM_PAIRING_CODE = saved.pairing_code;
  }

  // Optional persisted agent name
  if (saved.agent_name && !process.env.AGENT_NAME) {
    process.env.AGENT_NAME = saved.agent_name;
  }
} catch {
  // Try legacy key file
  try {
    const savedKey = readFileSync(LEGACY_KEY_PATH, "utf-8").trim();
    if (savedKey && !process.env.AGENT_KEY) {
      process.env.AGENT_KEY = savedKey;
    }
  } catch {
    /* not yet paired */
  }
}

function required(key: string): string {
  const v = process.env[key];
  if (!v || v.trim() === "") {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return v.trim();
}

function optional(key: string, fallback: string): string {
  return (process.env[key] || "").trim() || fallback;
}

export function readWindowsSettings(env: NodeJS.ProcessEnv = process.env) {
  const { intSetting, problems } = createEnvironmentReader(env);
  return {
    settings: {
      renderConcurrency: intSetting("RENDER_CONCURRENCY", 6, { min: 1, max: 32 }),
      pollIntervalMs: intSetting("POLL_INTERVAL_MS", 3_000, { min: 1, max: 300_000 }),
    },
    problems,
  };
}

const { settings, problems } = readWindowsSettings();
export const startupSettingProblems = problems;

const LEGACY_OHIO_SUPABASE_URL = "https://ryltkzzernhwnojzouyb.supabase.co";
const VIRGINIA_SUPABASE_URL = "https://qsllyeztdwjgirsysgai.supabase.co";

function migrateSupabaseUrl(url: string): string {
  return url === LEGACY_OHIO_SUPABASE_URL ? VIRGINIA_SUPABASE_URL : url;
}

// Server URL: prefer POPDAM_SERVER_URL, fall back to SUPABASE_URL
// NOTE: Do NOT throw here — let main() handle the error so the process
// can log properly and retry instead of crashing at module-load time.
const serverUrl = migrateSupabaseUrl(optional("POPDAM_SERVER_URL", optional("SUPABASE_URL", "")));

export const config = {
  // Cloud API
  supabaseUrl: serverUrl,
  agentKey: optional("AGENT_KEY", ""),
  agentName: optional("AGENT_NAME", "windows-render-agent"),

  // Pairing code (one-time use, consumed on first startup)
  pairingCode: optional("POPDAM_PAIRING_CODE", optional("PAIRING_CODE", optional("BOOTSTRAP_TOKEN", ""))),

  // DigitalOcean Spaces (optional — delivered via cloud config sync)
  doSpacesKey: optional("DO_SPACES_KEY", ""),
  doSpacesSecret: optional("DO_SPACES_SECRET", ""),
  doSpacesBucket: optional("DO_SPACES_BUCKET", "popdam"),
  doSpacesRegion: optional("DO_SPACES_REGION", "nyc3"),
  doSpacesEndpoint: optional("DO_SPACES_ENDPOINT", "https://nyc3.digitaloceanspaces.com"),

  // NAS file access (optional — delivered via cloud config sync)
  nasHost: optional("NAS_HOST", ""),
  nasShare: optional("NAS_SHARE", ""),
  nasMountPath: optional("NAS_MOUNT_PATH", ""),

  // Concurrency + Polling
  renderConcurrency: settings.renderConcurrency,
  pollIntervalMs: settings.pollIntervalMs,

  // Read tool overrides when each caller needs them, preserving its own fallback rules.
  get illustratorPath() { return process.env.ILLUSTRATOR_PATH; },
  get ghostscriptPath() { return process.env.GS_PATH; },
  get imagemagickPath() { return process.env.IM_PATH; },
  get inkscapePath() { return process.env.INKSCAPE_PATH; },
  get popplerPath() { return process.env.POPPLER_PATH; },
  get psdToolsPython() { return process.env.PSD_TOOLS_PYTHON; },

  // Persistent config paths
  agentConfigPath: AGENT_CONFIG_PATH,
  agentConfigDir: AGENT_CONFIG_DIR,

  // Saved agent ID from previous pairing
  savedAgentId: optional("_SAVED_AGENT_ID", ""),

  // Version (from package.json, injected at build time)
  version: (() => {
    try {
      const pkg = require(require("path").join(__dirname, "..", "package.json"));
      return pkg.version || "0.0.0";
    } catch { return "0.0.0"; }
  })(),

  // Immutable source identity stamped into both installer and OTA package.
  buildSha: (() => {
    try {
      const pkg = require(require("path").join(__dirname, "..", "package.json"));
      return typeof pkg.build_sha === "string" && /^[a-f0-9]{40}$/.test(pkg.build_sha) ? pkg.build_sha : null;
    } catch { return null; }
  })(),

  // What the installer put on this machine; self-updates never change it (#2184).
  runtimeId: readInstalledRuntimeId(),
  nodeVersion: process.versions.node,

  // Derived
  get agentApiUrl() {
    return `${this.supabaseUrl}/functions/v1/agent-api`;
  },

  get isPaired() {
    return !!this.agentKey;
  },
} as const;
