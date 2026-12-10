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

  // Unseals the six AI provider keys (anthropic, openai, openrouter, google, meta, scaledown),
  // which come ONLY from the POP Admin Portal central store — never from env or admin_config.
  aiKeyEncryptionSecret: optional("AI_KEY_ENCRYPTION_SECRET", ""),

  // Ephemeral Google Colab vision server fallback (admin_config.COLAB_VISION_CONFIG
  // is authoritative; used when an AI task selects a "colab-direct/..." model).
  colabVisionBaseUrl: optional("COLAB_VISION_BASE_URL", ""),
  colabVisionApiKey: optional("COLAB_VISION_API_KEY", ""),

  straitlyApiKey: optional("STRAITLY_API_KEY", ""),

  // SubQ (subq.ai) key — "subq-direct/..." models, used for batch ERP
  // product-category sorting. admin_config.SUBQ_API_KEY wins when saved.
  subqApiKey: optional("SUBQ_API_KEY", ""),

  // Legacy DeepSeek settings. Rich-PDF extraction uses Anthropic.
  deepSeekApiKey: optional("DEEPSEEK_API_KEY", ""),

  deepSeekBaseUrl: optional("DEEPSEEK_BASE_URL", "https://api.deepseek.com/chat/completions"),

  // How often to poll Supabase for pending operations (ms).
  // 1s gives near-instant responsiveness without significant DB load.
  pollIntervalMs: optionalInt("WORKER_POLL_INTERVAL_MS", 1_000),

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
} as const;
