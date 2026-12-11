/**
 * Shared AI-provider cascade for PDF page transcription (#708): ScaleDown →
 * OpenRouter → legacy direct Google/Anthropic, resolved from the model catalog.
 * Previously duplicated between the bridge and Windows pdf-text-sampler
 * modules; the ScaleDown envelope rules and OpenRouter failure handling must
 * stay in lockstep, so they live here once.
 *
 * Platform branches are injected by each agent's sampler wrapper:
 *   - loadAnthropicSdk: the bridge eagerly imports @anthropic-ai/sdk (its
 *     Docker image ships it); the Windows agent loads it lazily via require()
 *     because OTA dist updates may not include it.
 *   - directPdfVision: Windows-only lease-bound route for `meta-direct/`
 *     selections (docs/MODEL_RULES.md). When absent, a meta-direct selection
 *     fails closed with the caller's message instead of ever reaching
 *     openrouter.ai — the bridge has no lease and must never forward one.
 */

import { assertModelInPool, ModelNotInPoolError } from "./model-pool-core.js";
import { logger } from "./logger.js";

export const PDF_EXTRACTION_PROMPT = "Transcribe only text that is visually legible. Preserve reading order where possible. Do not infer, complete, correct, or invent unclear text. Omit unreadable text. Return only the transcription.";

const SCALEDOWN_URL = "https://api.scaledown.xyz/v1/chat/completions";

export interface PdfAiModelDef {
  id: string;
  provider: string;
  apiModel: string;
  capabilities: string[];
}

/** The AI fields both agents' AiConfig carry (structurally compatible). */
export interface PdfAiVisionConfig {
  models: PdfAiModelDef[];
  pdf_extraction: { ai_vision_model_id: string } | null;
  googleApiKey: string;
  anthropicApiKey: string;
  openRouterApiKey?: string;
  /** OpenAI direct key; used for openai/* models unless openAiRoute is "openrouter". */
  openAiApiKey?: string;
  openAiRoute?: "direct" | "openrouter";
  /** Meta direct key for non-leased `meta-direct/*` PDF transcription. */
  metaApiKey?: string;
  scaleDownApiKey?: string;
  /** Straitly gateway key: Luna and Haiku models always go through api.straitly.ai. */
  straitlyApiKey?: string;
  aiTaskModels?: Record<string, string>;
  /** admin_config.AI_MODEL_POOL as delivered by agent-api; null = unreadable (refuse). */
  modelPool?: unknown;
}

export interface PdfAiVisionDeps {
  /** Returns the Anthropic SDK class (or its module namespace), or null when unavailable. */
  loadAnthropicSdk: () => unknown;
  /** Windows-only: server-side content-lease route for meta-direct/ selections. */
  directPdfVision?: (page: Buffer) => Promise<string>;
  /** Error thrown when a meta-direct/ selection has no lease route (fail closed). */
  metaDirectUnavailableMessage: string;
}

/**
 * ScaleDown's summarize model takes the page as a base64 `document` (its own
 * non-standard field, the same shape the worker's image tagging uses) and
 * usually answers with {"summary": "..."} — unwrap it, but accept plain text.
 * A truncated or error envelope is an error, not page text: extraction output
 * is indexed for search and fed into image tagging, so JSON must never land
 * there (the worker's ScaleDown client rejects the same condition).
 */
async function transcribeWithScaleDown(base64: string, apiKey: string): Promise<string> {
  const resp = await fetch(SCALEDOWN_URL, {
    method: "POST",
    headers: { "x-api-key": apiKey, "content-type": "application/json" },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model: "summarize",
      messages: [
        { role: "system", content: PDF_EXTRACTION_PROMPT },
        { role: "user", content: "Transcribe the document image." },
      ],
      document: base64,
      document_mime_type: "image/png",
      max_tokens: 4096,
    }),
  });
  const body = await resp.text();
  if (!resp.ok) throw new Error(`ScaleDown ${resp.status}: ${body.slice(0, 200)}`);
  const payload = JSON.parse(body) as { choices?: Array<{ message?: { content?: string }; finish_reason?: string }> };
  const choice = payload.choices?.[0];
  if (choice?.finish_reason === "length") throw new Error("ScaleDown PDF transcription hit the output token limit");
  const content = choice?.message?.content;
  if (!content || !content.trim()) throw new Error("ScaleDown returned an empty PDF transcription");
  const trimmed = content.trim();
  let envelope: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) envelope = parsed as Record<string, unknown>;
  } catch {
    // Not JSON — the model answered with the transcription itself.
  }
  if (envelope && ("summary" in envelope || "finish_reason" in envelope || "error" in envelope)) {
    // The envelope's own finish_reason/error wins over a partial summary —
    // same rule as the worker's ScaleDown client.
    if (envelope.finish_reason === "length") throw new Error("ScaleDown PDF transcription hit the output token limit");
    if (envelope.error) throw new Error(`ScaleDown returned an error envelope: ${trimmed.slice(0, 200)}`);
    if (typeof envelope.summary === "string" && envelope.summary.trim()) return envelope.summary.trim();
    throw new Error(`ScaleDown returned no transcription text: ${trimmed.slice(0, 200)}`);
  }
  return trimmed;
}

/**
 * Runs AI_TASK_MODELS.pdf_extraction; if that call fails and
 * pdf_extraction_fallback is set, runs the fallback once (bake-off 2026-12-08:
 * docs/decisions/2026-12-08-pdf-extraction-model-bakeoff.md). A Model Pool
 * refusal is never failed over: an unticked model is a configuration error.
 */
export function isStraitlyForcedModel(model: string): boolean {
  return /(^|[/-])(luna|haiku)([-.:]|$)/i.test(model.trim());
}

export function straitlyModelId(model: string): string {
  return model.trim().split(":")[0].replace(/^[^/]+\//, "");
}

async function transcribeWithStraitly(base64: string, model: string, apiKey: string): Promise<string> {
  const res = await fetch("https://api.straitly.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model,
      messages: [{
        role: "user",
        content: [
          { type: "image_url", image_url: { url: `data:image/png;base64,${base64}` } },
          { type: "text", text: PDF_EXTRACTION_PROMPT },
        ],
      }],
    }),
  });
  if (!res.ok) throw new Error(`Straitly API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: string; refusal?: string } }> };
  const choice = data.choices?.[0];
  if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new Error("Straitly refused PDF transcription");
  if (!choice?.message || typeof choice.message.content !== "string") throw new Error("Straitly returned a malformed PDF transcription response");
  if (choice.finish_reason === "length") throw new Error("Straitly PDF transcription hit the output token limit");
  const text = choice.message.content.trim();
  if (!text) throw new Error("Straitly returned an empty PDF transcription");
  return text;
}

async function transcribeWithAnthropic(base64: string, model: string, apiKey: string): Promise<string> {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    signal: AbortSignal.timeout(60_000),
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: base64 } },
          { type: "text", text: PDF_EXTRACTION_PROMPT },
        ],
      }],
    }),
  });
  if (!resp.ok) throw new Error(`Anthropic API ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
  const data = await resp.json() as { stop_reason?: string; content?: Array<{ type?: string; text?: string }> };
  if (data.stop_reason === "max_tokens") throw new Error("Anthropic PDF transcription hit the output token limit");
  const text = (data.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
  if (!text) throw new Error("Anthropic returned an empty PDF transcription");
  return text;
}

async function transcribeWithMetaDirect(base64: string, model: string, apiKey: string): Promise<string> {
  const bareModel = model.trim();
  if (!bareModel) throw new Error("PDF AI meta-direct model has no model name");
  const resp = await fetch("https://api.meta.ai/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      model: bareModel,
      input: [{
        role: "user",
        content: [
          { type: "input_image", image_url: `data:image/png;base64,${base64}` },
          { type: "input_text", text: PDF_EXTRACTION_PROMPT },
        ],
      }],
      max_output_tokens: 4096 + 16_384,
    }),
  });
  if (!resp.ok) throw new Error(`Meta Model API ${resp.status}: ${(await resp.text()).slice(0, 200)}`);
  const data = await resp.json() as {
    status?: string;
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (data.status !== "completed" || !Array.isArray(data.output)) {
    throw new Error("Meta Model API returned an incomplete PDF transcription response");
  }
  const parts = data.output.filter((entry) => entry.type === "message").flatMap((entry) => entry.content ?? []);
  if (parts.some((part) => part.type === "refusal")) throw new Error("Meta Model API refused PDF transcription");
  const text = parts
    .filter((part) => part.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("Meta Model API returned an empty PDF transcription");
  return text;
}

export async function callPdfAiVision(
  pngBuffer: Buffer,
  aiConfig: PdfAiVisionConfig,
  deps: PdfAiVisionDeps,
): Promise<string> {
  const fallback = aiConfig.aiTaskModels?.pdf_extraction_fallback?.trim();
  try {
    return await callSelectedPdfAiVision(pngBuffer, aiConfig, deps);
  } catch (err) {
    if (!fallback || err instanceof ModelNotInPoolError) throw err;
    logger.warn("PDF AI vision: primary model failed, trying fallback", {
      primary: aiConfig.aiTaskModels?.pdf_extraction, fallback, error: (err as Error).message,
    });
    return callSelectedPdfAiVision(pngBuffer, {
      ...aiConfig,
      aiTaskModels: { ...aiConfig.aiTaskModels, pdf_extraction: fallback },
    }, deps);
  }
}

async function callSelectedPdfAiVision(
  pngBuffer: Buffer,
  aiConfig: PdfAiVisionConfig,
  deps: PdfAiVisionDeps,
): Promise<string> {
  // Model Pool enforcement (docs/MODEL_RULES.md): an unticked model never runs.
  if (aiConfig.modelPool !== undefined) {
    const selectedModel = aiConfig.aiTaskModels?.pdf_extraction?.trim() || aiConfig.pdf_extraction?.ai_vision_model_id?.trim() || "";
    if (selectedModel) assertModelInPool(selectedModel, aiConfig.modelPool);
  }
  // Checked before everything else: if a PopSG lease-bound direct route is
  // provided, always use it. Otherwise non-leased DAM transcription falls back
  // to direct Meta Responses API when metaApiKey is configured; without either,
  // fail closed instead of posting meta-direct/ to openrouter.ai.
  const selectedMetaModel = aiConfig.aiTaskModels?.pdf_extraction?.trim()
    || aiConfig.pdf_extraction?.ai_vision_model_id?.trim()
    || "";
  if (selectedMetaModel.startsWith("meta-direct/")) {
    if (deps.directPdfVision) return deps.directPdfVision(pngBuffer);
    if (aiConfig.metaApiKey) {
      return transcribeWithMetaDirect(
        pngBuffer.toString("base64"),
        selectedMetaModel.slice("meta-direct/".length),
        aiConfig.metaApiKey,
      );
    }
    throw new Error(deps.metaDirectUnavailableMessage);
  }

  const base64 = pngBuffer.toString("base64");

  // Checked before the OpenRouter path: a ScaleDown id must never be posted
  // to openrouter.ai, which does not host it.
  if (aiConfig.aiTaskModels?.pdf_extraction?.trim().startsWith("scaledown/")) {
    if (!aiConfig.scaleDownApiKey) throw new Error("SCALEDOWN_API_KEY is not configured in Settings");
    return transcribeWithScaleDown(base64, aiConfig.scaleDownApiKey);
  }

  // Owner decision 2026-12-11: every Luna/Haiku model goes through Straitly.
  const legacyId = aiConfig.pdf_extraction?.ai_vision_model_id?.trim() ?? "";
  const legacyApiModel = aiConfig.models.find((m) => m.id === legacyId)?.apiModel ?? "";
  const straitlyCandidate = aiConfig.aiTaskModels?.pdf_extraction?.trim() || legacyApiModel || legacyId;
  if (isStraitlyForcedModel(straitlyCandidate)) {
    if (!aiConfig.straitlyApiKey) throw new Error("STRAITLY_API_KEY is not configured in the POP Admin Portal");
    return transcribeWithStraitly(base64, straitlyModelId(straitlyCandidate), aiConfig.straitlyApiKey);
  }

  // anthropic-direct/<model> goes straight to Anthropic (PopDAM's OpenRouter
  // data policy blocks Claude). No silent fallback: a missing key is an error.
  const selectedId = aiConfig.aiTaskModels?.pdf_extraction?.trim() ?? "";
  if (selectedId.startsWith("anthropic-direct/")) {
    if (!aiConfig.anthropicApiKey) throw new Error("ANTHROPIC_API_KEY is not configured in Settings");
    return transcribeWithAnthropic(base64, selectedId.slice("anthropic-direct/".length), aiConfig.anthropicApiKey);
  }

  // OpenAI models go to OpenAI directly unless the admin switch says
  // OpenRouter. No silent fallback: a missing key is an error.
  const selected = aiConfig.aiTaskModels?.pdf_extraction?.trim() ?? "";
  if (selected.toLowerCase().startsWith("openai/") && aiConfig.openAiRoute !== "openrouter") {
    if (!aiConfig.openAiApiKey) throw new Error("OPENAI_API_KEY is not configured; set it in Settings or switch OpenAI models to OpenRouter");
    const catalogDef = aiConfig.models.find((m) => m.id === selected);
    if (catalogDef && !catalogDef.capabilities.includes("vision")) throw new Error(`PDF AI model ${selected} does not support vision`);
    const directModel = selected.split(":")[0].slice("openai/".length).trim();
    if (!directModel) throw new Error(`PDF AI model ${selected} has no OpenAI model name`);
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${aiConfig.openAiApiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model: directModel,
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/png;base64,${base64}` } },
            { type: "text", text: PDF_EXTRACTION_PROMPT },
          ],
        }],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: string; refusal?: string } }> };
    const choice = data.choices?.[0];
    if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new Error("OpenAI refused PDF transcription");
    if (!choice?.message || typeof choice.message.content !== "string") throw new Error("OpenAI returned a malformed PDF transcription response");
    return choice.message.content.trim();
  }

  // ── Path 1: OpenRouter (preferred when key is configured) ───────────────
  if (aiConfig.openRouterApiKey) {
    const model = aiConfig.aiTaskModels?.pdf_extraction;
    if (!model) throw new Error("PDF AI configuration has an OpenRouter key but no pdf_extraction model");
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${aiConfig.openRouterApiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model,
        messages: [{
          role: "user",
          content: [
            { type: "image_url", image_url: { url: `data:image/png;base64,${base64}` } },
            { type: "text", text: PDF_EXTRACTION_PROMPT },
          ],
        }],
      }),
    });
    if (!res.ok) throw new Error(`OpenRouter API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = await res.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: string; refusal?: string } }> };
    const choice = data.choices?.[0];
    if (choice?.message?.refusal || choice?.finish_reason === "content_filter") throw new Error("OpenRouter refused PDF transcription");
    if (!choice?.message || typeof choice.message.content !== "string") throw new Error("OpenRouter returned a malformed PDF transcription response");
    return choice.message.content.trim();
  }

  // ── Path 2: Legacy direct API (backward compat when no OpenRouter key) ──
  const modelId = aiConfig.pdf_extraction?.ai_vision_model_id;
  if (!modelId) throw new Error("No usable PDF AI provider is configured");

  const modelDef = aiConfig.models.find((m) => m.id === modelId);
  if (!modelDef) {
    logger.warn("PDF text sample: ai vision model not found in catalog", { modelId });
    throw new Error(`PDF AI model ${modelId} was not found in the catalog`);
  }
  if (!modelDef.capabilities.includes("vision")) {
    logger.warn("PDF text sample: selected model has no vision capability", { modelId });
    throw new Error(`PDF AI model ${modelId} does not support vision`);
  }

  if (modelDef.provider === "google") {
    if (!aiConfig.googleApiKey) {
      logger.warn("PDF text sample: GOOGLE_AI_API_KEY not configured");
      throw new Error("GOOGLE_AI_API_KEY is not configured");
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelDef.apiModel}:generateContent?key=${aiConfig.googleApiKey}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { inlineData: { mimeType: "image/png", data: base64 } },
            { text: PDF_EXTRACTION_PROMPT },
          ],
        }],
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 200)}`);
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await res.json() as any;
    return (data?.candidates?.[0]?.content?.parts?.[0]?.text as string || "").trim();

  } else if (modelDef.provider === "anthropic") {
    if (!aiConfig.anthropicApiKey) {
      logger.warn("PDF text sample: ANTHROPIC_API_KEY not configured");
      throw new Error("ANTHROPIC_API_KEY is not configured");
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const AnthropicLib = deps.loadAnthropicSdk() as any;
    if (!AnthropicLib) throw new Error("@anthropic-ai/sdk not installed");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Anthropic: any = AnthropicLib.default ?? AnthropicLib;
    const anthropic = new Anthropic({ apiKey: aiConfig.anthropicApiKey });
    const aiResponse = await anthropic.messages.create({
      model: modelDef.apiModel,
      max_tokens: 2048,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/png", data: base64 } },
          { type: "text", text: PDF_EXTRACTION_PROMPT },
        ],
      }],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const first = aiResponse.content[0] as any;
    return (first?.type === "text" ? (first.text as string) : "").trim();
  }

  logger.warn("PDF text sample: unsupported ai vision provider", { provider: modelDef.provider });
  throw new Error(`Unsupported PDF AI provider: ${modelDef.provider}`);
}
