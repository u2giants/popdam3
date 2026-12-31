/**
 * The vision models an administrator may choose from.
 */
import { json } from "../http.ts";
import { serviceClient } from "../service-client.ts";

// ── Route: get-openrouter-vision-models (reads central POP Admin catalog cache) ─

export async function handleGetOpenrouterVisionModels() {
  const db = serviceClient();
  const { data: rows, error } = await db
    .schema("core")
    .from("ai_provider_catalog_cache")
    .select("provider_id, models_json, warning, last_error");
  if (error) {
    return json({
      ok: true,
      models: [],
      catalog_warning: `AI catalog cache unavailable: ${error.message}`,
      provider_errors: {},
    });
  }
  const models: Array<Record<string, unknown>> = [];
  const providerErrors: Record<string, string> = {};
  let catalogWarning: string | null = null;
  for (const row of (rows ?? []) as Array<{ provider_id: string; models_json?: unknown[]; warning?: string | null; last_error?: string | null }>) {
    if (Array.isArray(row.models_json)) {
      for (const item of row.models_json) {
        if (item && typeof item === "object") models.push(item as Record<string, unknown>);
      }
    }
    const issue = row.last_error || row.warning;
    if (issue) {
      providerErrors[row.provider_id] = issue;
      if (row.provider_id === "openrouter" && !catalogWarning) catalogWarning = issue;
    }
  }
  return json({
    ok: true,
    models,
    catalog_warning: catalogWarning,
    provider_errors: providerErrors,
  });
}
