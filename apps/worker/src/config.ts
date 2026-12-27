/**
 * Worker configuration — loaded from environment variables.
 */
import { createEnvironmentReader } from "./env.js";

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

export function readWorkerSettings(env: NodeJS.ProcessEnv = process.env) {
  const { intSetting, problems } = createEnvironmentReader(env);
  const dayLimit = intSetting("WORKER_MAX_CONCURRENT_RUNS", 1, { min: 1, max: 4 });
  let retryHours = Number(env.RICH_PDF_RETRY_AFTER_HOURS?.trim() || 24);
  if (!Number.isFinite(retryHours) || retryHours <= 0) {
    problems.push("RICH_PDF_RETRY_AFTER_HOURS must be a finite number greater than 0; using its default");
    retryHours = 24;
  }
  const settings = {
    pollIntervalMs: intSetting("WORKER_POLL_INTERVAL_MS", 1_000, { min: 1, max: 300_000 }),
    maxConcurrentRuns: dayLimit,
    // From 10 PM to 5 AM New York time. An unset limit follows the day limit.
    maxConcurrentRunsOffHours: intSetting("WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS", dayLimit, { min: 1, max: 20 }),
    aiBatchConcurrency: intSetting("AI_BATCH_CONCURRENCY", 50, { min: 1, max: 200 }),
    aiBatchSize: intSetting("AI_BATCH_SIZE", 50, { min: 1, max: 1_000 }),
    richPdfRetryAfterHours: retryHours,
    richPdfMetaBatchSize: intSetting("RICH_PDF_META_BATCH_SIZE", 20, { min: 1, max: 1_000 }),
    richPdfBatchSize: intSetting("RICH_PDF_BATCH_SIZE", 1_000, { min: 1, max: 10_000 }),
    metaContributorConcurrency: intSetting("META_CONTRIBUTOR_CONCURRENCY", 2, { min: 1, max: 32 }),
    zaiCodingConcurrency: intSetting("ZAI_CODING_CONCURRENCY", 6, { min: 0, max: 32 }),
  };
  return { settings, problems };
}

const { settings, problems } = readWorkerSettings();
export const startupSettingProblems = problems;

export const config = {
  supabaseUrl: required("SUPABASE_URL"),
  supabaseServiceRoleKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  // New-format server key used only when invoking Supabase Edge Functions.
  // The legacy JWT service-role key remains the database client credential.
  supabaseSecretKey: optional("SUPABASE_SECRET_KEY", ""),

  // Unseals the AI provider keys (anthropic, openai, openrouter, google, meta, scaledown,
  // subq, straitly, zai),
  // which come ONLY from the POP Admin Portal central store — never from env or admin_config.
  aiKeyEncryptionSecret: optional("AI_KEY_ENCRYPTION_SECRET", ""),

  // Ephemeral Google Colab vision server fallback (admin_config.COLAB_VISION_CONFIG
  // is authoritative; used when an AI task selects a "colab-direct/..." model).
  colabVisionBaseUrl: optional("COLAB_VISION_BASE_URL", ""),
  colabVisionApiKey: optional("COLAB_VISION_API_KEY", ""),

  // SubQ, Straitly and Z.ai Coding keys come only from the POP Admin Portal
  // central store (see provider-api-key.ts); DeepSeek models run via OpenRouter.

  ...settings,
  // This retired flag is checked on demand for the warning only.
  get zaiCodingOnly() { return process.env.ZAI_CODING_ONLY ?? ""; },

  // apps/text-embed (SigLIP2 text tower) endpoint and shared secret. The
  // database-managed values (admin_config.TEXT_EMBED_URL / _KEY) are
  // authoritative; these environment values are only a worker fallback,
  // mirroring the OpenRouter key rule.
  textEmbedUrl: optional("TEXT_EMBED_URL", ""),
  textEmbedKey: optional("TEXT_EMBED_KEY", ""),

  // Owner-selected operational destination for terminal bulk-operation failures.
  // Empty is intentional until an existing monitored destination is supplied.
  bulkOperationAlertWebhookUrl: optional("BULK_OPERATION_ALERT_WEBHOOK_URL", ""),

  // Microsoft Teams Workflows webhook that receives a missing-AI-key alert (#1955 follow-up).
  teamsAlertWebhookUrl: optional("TEAMS_ALERT_WEBHOOK_URL", ""),
} as const;
