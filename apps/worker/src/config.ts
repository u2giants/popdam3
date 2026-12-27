/**
 * Worker configuration — loaded from environment variables.
 */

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

function optionalInt(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const n = parseInt(raw, 10);
  return isNaN(n) ? fallback : n;
}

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

  // How often to poll Supabase for pending operations (ms).
  // 1s gives near-instant responsiveness without significant DB load.
  pollIntervalMs: optionalInt("WORKER_POLL_INTERVAL_MS", 1_000),

  // How many jobs may have a turn at the same time. 1: one after another.
  // Lanes and conflicts still decide which jobs may run together.
  maxConcurrentRuns: Math.max(1, optionalInt("WORKER_MAX_CONCURRENT_RUNS", 1)),
  // The same from 10 PM to 5 AM New York time (concurrent-run-limit.ts). Not set: the limit above.
  maxConcurrentRunsOffHours: Math.max(1, optionalInt("WORKER_MAX_CONCURRENT_RUNS_OFF_HOURS", optionalInt("WORKER_MAX_CONCURRENT_RUNS", 1))),

  // Parallel AI calls per AI tagging batch.
  // With the persistent worker (no 45s timeout) we can sustain high concurrency.
  aiBatchConcurrency: optionalInt("AI_BATCH_CONCURRENCY", 50),

  // Assets fetched per AI tagging batch
  aiBatchSize: optionalInt("AI_BATCH_SIZE", 50),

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
