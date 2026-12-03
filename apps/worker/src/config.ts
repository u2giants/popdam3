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

  // OpenRouter API key — single gateway for most AI providers
  openRouterApiKey: optional("OPENROUTER_API_KEY", ""),
  aiKeyEncryptionSecret: optional("AI_KEY_ENCRYPTION_SECRET", ""),

  // Direct Google Gemini key. The database-managed value is authoritative;
  // this environment value is only a worker fallback during config outages.
  googleAiApiKey: optional("GOOGLE_AI_API_KEY", ""),

  // Meta Model API direct key — used when an AI task selects a
  // "meta-direct/..." model such as Muse Spark 1.3 Contributor.
  metaApiKey: optional("META_API_KEY", ""),

  // Ephemeral Google Colab vision server fallback (admin_config.COLAB_VISION_CONFIG
  // is authoritative; used when an AI task selects a "colab-direct/..." model).
  colabVisionBaseUrl: optional("COLAB_VISION_BASE_URL", ""),
  colabVisionApiKey: optional("COLAB_VISION_API_KEY", ""),

  // ScaleDown (scaledown.ai) key — bake-off only, "scaledown/..." models.
  scaledownApiKey: optional("SCALEDOWN_API_KEY", ""),
  straitlyApiKey: optional("STRAITLY_API_KEY", ""),

  // SubQ (subq.ai) key — "subq-direct/..." models, used for batch ERP
  // product-category sorting. admin_config.SUBQ_API_KEY wins when saved.
  subqApiKey: optional("SUBQ_API_KEY", ""),

  // DeepSeek chat key for cacheable high-volume batch work (rich-PDF
  // extraction). Value lives in 1Password ai-provider-api-keys (deepseek
  // field); set DEEPSEEK_API_KEY in the Railway worker env. When
  // DEEPSEEK_BASE_URL points at OpenRouter, this must be an OpenRouter key.
  deepSeekApiKey: optional("DEEPSEEK_API_KEY", ""),

  // Chat-completions endpoint for the rich-PDF DeepSeek calls. Defaults to
  // DeepSeek's direct API; production sets https://openrouter.ai/api/v1/chat/completions
  // to route DeepSeek through OpenRouter (owner decision 2026-11-20).
  deepSeekBaseUrl: optional("DEEPSEEK_BASE_URL", "https://api.deepseek.com/chat/completions"),

  // Legacy direct Anthropic key (unused by the OpenRouter path; kept for
  // any residual direct calls).
  anthropicApiKey: optional("ANTHROPIC_API_KEY", ""),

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
