/**
 * Which models may read a PDF page. The agent heartbeat and the server-side
 * transcription routes both resolve them here, so they can never disagree.
 */
export interface PdfVisionModels {
  primary: string;
  fallback: string;
  /** Used when no primary is chosen. */
  sample: string;
}

type Assignment = { feature_key?: string | null; primary_model?: string | null; fallback_model?: string | null };

const text = (value: unknown, key: string): string => {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : null;
  return typeof v === "string" ? v.trim() : "";
};

/** Portal assignments win over the older admin_config values; a cleared portal fallback stays cleared. */
export function pdfVisionModels(
  assignments: readonly Assignment[] | null | undefined,
  legacyTaskModels: unknown,
  legacyPdfConfig: unknown,
): PdfVisionModels {
  const extraction = assignments?.find((a) => a.feature_key === "pdf_extraction");
  const sample = assignments?.find((a) => a.feature_key === "pdf_sample_vision");
  return {
    primary: text(extraction, "primary_model") || text(legacyTaskModels, "pdf_extraction"),
    fallback: extraction ? text(extraction, "fallback_model") : text(legacyTaskModels, "pdf_extraction_fallback"),
    sample: text(sample, "primary_model") || text(legacyPdfConfig, "ai_vision_model_id"),
  };
}

/** The model to run: the one the agent asked for if it is selected in Settings, else none. Older agents ask for none. */
export function pdfVisionModelToRun(models: PdfVisionModels, requested: unknown): string | null {
  if (typeof requested !== "string" || !requested.trim()) return models.primary || models.sample || null;
  const id = requested.trim();
  return [models.primary, models.fallback, models.sample].includes(id) ? id : null;
}
