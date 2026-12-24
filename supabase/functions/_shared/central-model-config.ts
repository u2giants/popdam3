import { type CentralPoolRow, poolFromCentral } from "./central-pool.ts";
import { pdfVisionModels } from "./pdf-vision-models.ts";

/** Retired PopDAM rows: the POP Admin Portal decides which models are allowed, chosen or used as backup. */
export const CENTRAL_MODEL_CONFIG_KEYS = ["AI_MODEL_POOL", "AI_TASK_MODELS", "PDF_EXTRACTION_CONFIG", "AI_MODELS"];

interface CentralModels {
  assignments?: Array<{ feature_key: string; primary_model?: string | null; fallback_model?: string | null }>;
  pool?: CentralPoolRow[];
}

/** The portal's choices in the shape PopDAM's read-only screens still ask for. Unreadable: nothing is allowed or chosen. */
export function centralModelConfig(runtime: CentralModels | null | undefined) {
  const tasks: Record<string, string> = {};
  for (const row of runtime?.assignments ?? []) {
    if (row.primary_model) tasks[row.feature_key] = row.primary_model;
    if (row.fallback_model) tasks[`${row.feature_key}_fallback`] = row.fallback_model;
  }
  const sample = pdfVisionModels(runtime?.assignments).sample;
  return {
    AI_MODEL_POOL: poolFromCentral(runtime?.pool, Object.values(tasks)),
    AI_TASK_MODELS: tasks,
    PDF_EXTRACTION_CONFIG: sample ? { ai_vision_model_id: sample } : null,
    AI_MODELS: [] as unknown[],
  };
}
