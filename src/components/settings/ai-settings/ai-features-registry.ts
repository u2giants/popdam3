import { type AiModelKeyField } from "@/lib/ai-model-config-save";
import { modelInPool, type AiModelEndpoint, type AiModelPool } from "@/lib/ai-model-options";

export interface AiProviderDefinition {
  id: string;
  label: string;
  endpoint: AiModelEndpoint | null;
  keyField: AiModelKeyField;
  configKey: string;
  placeholder: string;
  hint: string;
  canRefresh: boolean;
}

/** Every AI provider PopDAM has credentials or a model endpoint for. */
export const AI_PROVIDERS: readonly AiProviderDefinition[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    endpoint: "openrouter",
    keyField: "openRouterKey",
    configKey: "OPENROUTER_API_KEY",
    placeholder: "sk-or-…",
    hint: "A valid OpenRouter key is 73 characters (sk-or-v1- + 64 hex chars).",
    canRefresh: true,
  },
  {
    id: "google-direct",
    label: "Google Gemini (direct)",
    endpoint: "google-direct",
    keyField: "googleKey",
    configKey: "GOOGLE_AI_API_KEY",
    placeholder: "AIza…",
    hint: "Live Gemini models load from Google when saved; used for Direct Gemini Batch and agent PDF fallback.",
    canRefresh: true,
  },
  {
    id: "meta-direct",
    label: "Meta (Muse, direct)",
    endpoint: "meta-direct",
    keyField: "metaKey",
    configKey: "META_API_KEY",
    placeholder: "Enter Meta API key",
    hint: "Direct Meta Model API for Muse Spark Contributor.",
    canRefresh: true,
  },
  {
    id: "scaledown-direct",
    label: "ScaleDown (direct)",
    endpoint: "scaledown-direct",
    keyField: "scaleDownKey",
    configKey: "SCALEDOWN_API_KEY",
    placeholder: "Enter ScaleDown API key",
    hint: "Direct ScaleDown endpoint for PDF Text Extraction, Vision Bake-Off, and task compression.",
    canRefresh: true,
  },
  {
    id: "openai",
    label: "OpenAI",
    endpoint: "openai-direct",
    keyField: "openaiKey",
    configKey: "OPENAI_API_KEY",
    placeholder: "sk-proj-…",
    hint: "Direct OpenAI models (also used when OpenAI models route directly in General, and for Grid AI Helper).",
    canRefresh: true,
  },
  {
    id: "anthropic",
    label: "Anthropic",
    endpoint: "anthropic-direct",
    keyField: "anthropicKey",
    configKey: "ANTHROPIC_API_KEY",
    placeholder: "sk-ant-…",
    hint: "Direct Anthropic models (Rich PDF extraction batches and agent fallback).",
    canRefresh: true,
  },
];

export type AiFeatureArea = "Tagging & Classification" | "PDF & Documents" | "Search & Assistants";

export interface PopdamAiFeature {
  id: string;
  area: AiFeatureArea;
  label: string;
  description: string;
  connected: boolean;
  storage: "task_models" | "pdf_extraction_config" | "pool_direct" | "self_hosted";
  mode: "single" | "primary_fallback" | "pool_direct" | "self_hosted";
  taskKey?: string;
  fallbackKey?: string;
  providerPinKey?: string;
  defaultModel?: string;
  requiresVision?: boolean;
  requiresTools?: boolean;
  requiresStructuredOutput?: boolean;
  legacyModelNote?: string;
  navigateTarget?: { tab: string; subTab?: string };
}

/** Every place in PopDAM that uses AI, grouped by area. */
export const POPDAM_AI_FEATURES: readonly PopdamAiFeature[] = [
  {
    id: "vision_tagging",
    area: "Tagging & Classification",
    label: "Image Tagging",
    description: "Looks at one asset thumbnail and returns structured catalog tags, descriptions, and taxonomy IDs. Runs at bulk scale across the whole library.",
    connected: true,
    storage: "task_models",
    mode: "primary_fallback",
    taskKey: "vision_tagging",
    fallbackKey: "vision_tagging_fallback",
    providerPinKey: "vision_tagging_provider",
    defaultModel: "qwen/qwen3-vl-32b-instruct",
    requiresVision: true,
    requiresStructuredOutput: true,
  },
  {
    id: "text_classification",
    area: "Tagging & Classification",
    label: "ERP Classification",
    description: "Text-only classifier for product categories (Wall, Tabletop, etc.). Only used when deterministic ERP codes cannot resolve a category.",
    connected: true,
    storage: "task_models",
    mode: "single",
    taskKey: "text_classification",
    defaultModel: "anthropic/claude-haiku-4.5",
    requiresTools: true,
  },
  {
    id: "vision_bakeoff",
    area: "Tagging & Classification",
    label: "Vision Bake-Off",
    description: "Compares 2–5 vision models from Step 1 · Model Pool side by side on real assets.",
    connected: true,
    storage: "pool_direct",
    mode: "pool_direct",
    navigateTarget: { tab: "processing", subTab: "ai-bakeoff" },
  },
  {
    id: "pdf_extraction",
    area: "PDF & Documents",
    label: "PDF Text Extraction",
    description: "Last-resort vision reader for PDF/AI pages after native text extraction and local OCR both fail. Returns plain raw text.",
    connected: true,
    storage: "task_models",
    mode: "single",
    taskKey: "pdf_extraction",
    defaultModel: "google/gemini-2.5-flash",
    requiresVision: true,
  },
  {
    id: "pdf_sample_vision",
    area: "PDF & Documents",
    label: "PDF Text Sample Vision",
    description: "Vision model used by the PDF Text Sample runner (Settings → Processing → PDF Text) when native extraction and OCR fail.",
    connected: true,
    storage: "pdf_extraction_config",
    mode: "single",
    requiresVision: true,
  },
  {
    id: "rich_pdf_extraction",
    area: "PDF & Documents",
    label: "Rich PDF Extraction",
    description: "Extracts structured product data (materials, dimensions, compliance, Pantone, approvals) from tech-pack and licensing-sheet PDFs.",
    connected: true,
    storage: "task_models",
    mode: "single",
    taskKey: "rich_pdf_extraction",
  },
  {
    id: "grid_ai_helper",
    area: "Search & Assistants",
    label: "Grid AI Helper",
    description: "Answers natural-language filter and sort requests in the asset grid.",
    connected: false,
    storage: "task_models",
    mode: "single",
    taskKey: "grid_ai_helper",
    legacyModelNote: "OpenAI gpt-5.6-luna",
  },
  {
    id: "master_data_jev",
    area: "Search & Assistants",
    label: "Master Data JEV Matching",
    description: "Ranks candidate master-data matches via OpenRouter Decisions.",
    connected: false,
    storage: "task_models",
    mode: "single",
    taskKey: "master_data_jev",
    legacyModelNote: "OpenRouter liquid/d1.3-ultra (bake-off 2026-12-10; replaced typesafe/jev-1.13)",
  },
  {
    id: "search_embeddings",
    area: "Search & Assistants",
    label: "Smart Search & Image Embeddings",
    description: "Embeds asset thumbnails and search queries for Smart Search and Image Similarity.",
    connected: false,
    storage: "self_hosted",
    mode: "self_hosted",
    legacyModelNote: "self-hosted SigLIP2",
  },
];

export const TASK_MODEL_BRIEFS: Record<string, string> = {
  vision_tagging: `IMAGE TAGGING — model selection brief

WHAT THIS TASK DOES
Looks at one asset image (licensed-character artwork, a product photo, a tech pack or style-guide page, etc.) plus its file metadata and returns structured catalog metadata: descriptive tags, a one-sentence description, a short product-label "cover description", a scene description, asset type and art source, design style/reference, matched character / licensor / property IDs from a controlled in-house taxonomy, designer / technical-designer / freelancer names read off title blocks, and a deduplicated list of "Files Used" pulled from any attached tech-pack text. It runs as a single-turn image+text request (no chat history, no multi-step agent loop), at bulk-job scale across the whole library.

HOW THE CODE INVOKES THE MODEL
Most calls go through OpenRouter (OpenAI-compatible Chat Completions). The explicit meta-direct/muse-spark-1.3-contributor choice instead uses Meta Model API directly and requires a Meta API key below (with Railway environment fallback). The worker asks for structured output through a fallback ladder and takes whichever the model supports: (1) a forced tag_asset tool/function call; (2) json_schema structured outputs; (3) plain JSON mode with schema instructions in the prompt. It then validates that the required fields are present. So a model does NOT need native tool calling to qualify — it needs to reliably return valid JSON matching the schema through at least one of those mechanisms. It DOES need real image input; a text-only model cannot do this task.

WHAT IS FED TO THE MODEL
- One image: the asset's THUMBNAIL, not the full-resolution original — an already-compressed, downscaled raster sent inline. There is no separate high-res pass, so the model must read small detail (style numbers, fine print in title blocks, near-identical character variants) off a low-resolution image.
- A text prompt with: filename / path / type / existing tags; optionally the product's ERP description (used ONLY to derive the cover label — the prompt explicitly tells the model to ignore the image for that one field, because the image is often artwork rather than the finished product); optionally a slice of previously-extracted PDF/tech-pack text; and a "known taxonomy" block listing candidate licensors, properties, and characters each paired with its database UUID, so the model can return exact foreign-key matches instead of free text. This taxonomy block can be large, and optional company-specific tagging instructions may be appended.

WHAT WE EXPECT BACK
A structured object. Required: tags (string[]), ai_description, scene_description. Optional/nullable: cover_description (short product label, no licensor names/SKUs/dimensions), asset_type (art_piece | product), art_source enum, design_style, design_ref, character_ids (UUIDs — exact matches only), licensor_id / property_id (UUIDs), designer_name / technical_designer_name / freelancer_name, files_used (string[]). IDs must be chosen only from the provided taxonomy; the app defends against bad IDs (it strips them and retries on a foreign-key violation, and filters anything that isn't a valid UUID), but that is cleanup for a model that misbehaved — it is not a substitute for a model that follows the "use only listed IDs" rule.

CAPABILITIES THAT MATTER, AND WHY
- Vision is mandatory; reliable structured/JSON output through one of the three mechanisms above is mandatory. Native tool calling is nice-to-have, not required.
- Strong small-detail reading on a compressed thumbnail matters more than headline "supports high-res images", because the input is already downscaled.
- A comfortably large context window matters, because the taxonomy block plus metadata and PDF text can be sizable.
- Instruction-following fidelity matters more than creative captioning: the model must honor narrow rules (only use listed UUIDs, derive the cover label from ERP text not the image, follow company tagging instructions) rather than free-associate.
- Because it runs across the entire library, per-call cost and throughput are real constraints — this is a high-volume task, not a one-off.

MODEL BEHAVIORS THAT HELP OR HURT (lessons, not endorsements)
- Content-filter refusals are a known failure mode. The pipeline carries special handling for vision models/providers (Alibaba/Qwen-style hosts have shown this) that reject an image during content inspection — "inappropriate content", failed media download — and it treats those as model-specific failures worth routing to a fallback model. For a library that is mostly licensed characters and product art, a model with an over-eager content filter will fail systematically on ordinary assets; prefer models that process normal product/character imagery without spurious refusals.
- UUID hallucination is a known failure mode: models that invent taxonomy IDs instead of matching the provided list create bad links (guarded against, but wasteful and lossy). Prefer a model that obeys "only use IDs from this list, otherwise leave it null."
- Prose-only vision models that describe the picture but won't commit to the schema are disqualified regardless of how good the caption is.

HOW TO EVALUATE CANDIDATES
Use the Vision Bake-Off tool in this same Settings > Processing area: it runs candidate models against real assets, captures per-call cost and latency, and lets a human compare outputs field-by-field before committing a choice — better than picking on reputation alone. Batch-only (":batch") models cannot run in the Bake-Off; compare the same model without ":batch" there, then select its batch variant here.`,

  text_classification: `ERP CLASSIFICATION — model selection brief

WHAT THIS TASK DOES
Classifies a home-décor product into exactly ONE of a small, fixed set of categories (Wall, Tabletop, Clock, Storage, Workspace, Floor, Garden, Other). Closed-vocabulary, single-label, TEXT-ONLY (no image). It runs only as a fallback for records that lack a reliable deterministic category mapping, so the model is a backstop for the ambiguous long tail, not the primary categorizer. Obvious-junk descriptions are filtered out in code before the model is ever called, so the model only sees plausible, real product descriptions.

HOW THE CODE INVOKES THE MODEL
Through OpenRouter, single-turn and text-only. The worker chooses strict schema, JSON object, or a compatible classify_product tool call from the model's live capability profile. Invalid output is recorded as a failed item instead of being silently skipped.

WHAT IS FED TO THE MODEL
A system role framing it as a product-classification expert, then a prompt containing: the definition of each category, a set of hard rules, a list of explicit "correction examples" pairing a description with its correct category, and finally the item to classify — its style number, its text description, and a blob of raw ERP attribute fields. Everything the model reasons from is text and structured metadata.

WHAT WE EXPECT BACK
A structured result with three fields: category (one of the fixed enum values), confidence (0–1), and a short rationale. Confidence is not decorative: it gates automation — results above a confidence threshold are auto-applied to the product record, and results below it are queued for a human to review. The prompt explicitly tells the model not to guess and to report low confidence when a description is genuinely ambiguous.

CAPABILITIES THAT MATTER, AND WHY
- Rock-solid forced function calling with a strictly-typed enum + numeric confidence. This is the hard gate; a model that sometimes answers in prose or drifts off-enum is disqualified.
- Strong in-context instruction-following, because the whole task is applying this company's rules over the model's own generic priors.
- Well-calibrated confidence — unusually important here, because confidence directly decides auto-apply vs. human review. A systematically over-confident model is actively harmful even when it is often right, since it will auto-apply its wrong answers instead of surfacing them.
- No vision, small context, short outputs. This is a cheap/fast, high-volume task — favor efficient models; heavyweight reasoning models buy little here.

MODEL BEHAVIORS THAT HELP OR HURT (lessons, not endorsements)
- The prompt deliberately carries a list of real past misclassifications as corrections — for example, in this catalog an "MDF box" or "wooden box" is decorative Wall art, not Storage; a "canvas" is Wall; a "shadowbox" is wall-mounted, not freestanding Storage. These exist because models default to the everyday meaning of a word ("box" ⇒ storage) and get it wrong for this business. A good model overrides its generic prior when the prompt gives it an explicit correction; a weak-instruction-following model repeats the generic mistake no matter how many corrections it is shown. Test candidates specifically on these counter-intuitive cases, not just easy ones.`,

  pdf_extraction: `PDF TEXT EXTRACTION — model selection brief

WHAT THIS TASK DOES
Pulls readable text out of a PDF (or Illustrator file) page so it can be searched and can feed context into image tagging. This is important: the AI vision model is the LAST resort in a cascade, not the primary extractor. The cascade is: (1) native text extraction from the PDF's real text layer; (2) if that comes back nearly empty, render the page to an image and run local OCR (Tesseract); (3) only if OCR is also nearly empty does the rendered page image go to an AI vision model. Very large files are skipped before any of this. Because the AI step fires only after both a real text layer AND local OCR have already failed, it disproportionately sees the hardest pages — poor scans, stylized or decorative type, dense tech-pack layouts, skewed pages, small print mixed with imagery.

HOW THE CODE INVOKES THE MODEL
Not through OpenRouter. This path selects a model from a provider-agnostic catalog and calls the provider's API directly (Google or Anthropic today, chosen by the catalog entry's provider field), sending the rendered page as an inline image. The one exception is the scaledown/summarize model, which goes to ScaleDown's own endpoint using the ScaleDown API key saved above — the key must already be saved (the selector warns if it is not), and it is a small flat-rate model rather than a frontier vision model. The model entry must declare a vision capability or it is skipped. It is a plain text-completion vision call: no tools, no function calling, no JSON schema. The instruction is essentially "extract all text from this page and return only the raw text, no commentary."

WHAT IS FED TO THE MODEL
A single rendered page image (one page, upscaled for legibility) as an inline image, and that one plain instruction. No partial text from the earlier cascade steps is passed in as a hint — the model works from the image alone.

WHAT WE EXPECT BACK
Raw plain text — no structure, no fields. The result is tagged as AI-vision-sourced so downstream consumers know it is less trustworthy than deterministic text-layer or OCR output.

CAPABILITIES THAT MATTER, AND WHY
- Vision is mandatory. The single differentiator is raw OCR-grade text-recognition accuracy on degraded, low-quality, or oddly-laid-out pages — nothing else about the model matters much here.
- It must clear a HIGHER bar than ordinary OCR, because local OCR already tried and failed on exactly these pages upstream. A model that is merely "as good as Tesseract" adds nothing at this stage.
- No tool use, no large context window, no complex reasoning, no structured-output discipline are needed. Cost and speed still matter because this can run over a large backlog.

MODEL BEHAVIORS THAT HELP OR HURT (lessons, not endorsements)
- Faithfulness beats fluency. A model that hallucinates plausible-looking text on an illegible page is WORSE than one that returns little or nothing, because this output is trusted downstream (search, and as context fed into image tagging) and there is no schema or validation to catch invented text. Prefer a model that transcribes what is actually legible and leaves genuine gaps, over one that "smooths over" unreadable regions with confident guesses. Evaluate candidates on hard, low-quality scans specifically — the easy pages never reach this step.`,
};

/** Maps each model ID currently assigned to a connected feature to the labels of those features. */
export function assignedConnectedModels(
  savedTaskModels: Record<string, string>,
  savedPdfVisionModel: string,
): Map<string, string[]> {
  const usage = new Map<string, string[]>();
  const add = (modelId: string | undefined, label: string) => {
    const trimmed = modelId?.trim();
    if (!trimmed) return;
    const list = usage.get(trimmed) ?? [];
    if (!list.includes(label)) list.push(label);
    usage.set(trimmed, list);
  };

  add(savedTaskModels.vision_tagging, "Image Tagging");
  add(savedTaskModels.vision_tagging_fallback, "Image Tagging (fallback)");
  add(savedTaskModels.text_classification, "ERP Classification");
  add(savedTaskModels.pdf_extraction, "PDF Text Extraction");
  add(savedPdfVisionModel, "PDF Text Sample Vision");
  add(savedTaskModels.rich_pdf_extraction, "Rich PDF Extraction");

  return usage;
}

/**
 * Returns models that would be newly dropped from `savedPool` in `nextPool`
 * while still assigned to a connected AI feature.
 */
export function findDroppedInUseFeatures(
  savedPool: AiModelPool,
  nextPool: AiModelPool,
  catalogModelIds: readonly string[],
  savedTaskModels: Record<string, string>,
  savedPdfVisionModel: string,
): Array<{ modelId: string; featureLabels: string[] }> {
  const usage = assignedConnectedModels(savedTaskModels, savedPdfVisionModel);
  const candidates = new Set<string>([...catalogModelIds, ...usage.keys()]);
  const dropped: Array<{ modelId: string; featureLabels: string[] }> = [];

  for (const modelId of candidates) {
    const featureLabels = usage.get(modelId);
    if (!featureLabels?.length) continue;
    if (modelInPool(modelId, savedPool) && !modelInPool(modelId, nextPool)) {
      dropped.push({ modelId, featureLabels });
    }
  }

  return dropped;
}
