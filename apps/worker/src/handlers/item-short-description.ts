/**
 * Item short description — "shorten-item-descriptions" operation.
 *
 * Library cover cards show a very short display description. The full ColdLion
 * Item Master description is copied nightly into style_groups.item_description
 * (source 'coldlion') by public.refresh_sku_human_description(), which also
 * enqueues this operation whenever a short description is missing or stale.
 *
 * Models were picked by the 2026-12-08 bake-off
 * (docs/bake-offs/2026-12-08-short-description-writer-model.md):
 * admin_config.AI_TASK_MODELS.item_short_description (SubQ Savant 1.4), and
 * item_short_description_fallback (DeepSeek V4.1 Flash 1017, a separate provider)
 * for any item the primary fails. Blank settings use DEFAULT_SHORT_DESCRIPTION_MODEL.
 * ERP category sorting has its own settings and is not affected.
 * A short description whose source is 'manual' is human-entered and is never overwritten.
 */

import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { getOpenRouterApiKey } from "../openrouter-key.js";
import { getMetaApiKey } from "../provider-api-key.js";
import { centralRouteKey, type ChatMessage } from "../openrouter.js";
import { CentralAiKeyUnavailableError, getCentralKeyStatus } from "../shared-ai-config.js";
import { getRuntimeModelCapabilities, type ModelCapabilities } from "../model-capabilities.js";
import { executeStructuredOutput } from "../structured-output.js";
import { isMetaDirectModel, isTerminalMetaModelApiError, metaChatCompletion } from "../meta-model-api.js";
import { getSubqApiKey } from "../provider-api-key.js";
import { isSubqDirectModel, subqChat } from "../subq.js";
import { parseStructuredJson } from "../structured-output.js";
import { isModelNotInPoolError } from "../model-pool.js";
import type { BatchResult, OpState } from "../types.js";

export const SHORT_DESCRIPTION_MAX_CHARS = 40;
/** Backup writer, and the model used when no setting is saved. */
export const DEFAULT_SHORT_DESCRIPTION_MODEL = "deepseek/deepseek-v4.1-flash-1017";
export const SHORT_DESCRIPTION_TASK_KEY = "item_short_description";
export const SHORT_DESCRIPTION_FALLBACK_TASK_KEY = "item_short_description_fallback";
const SCAN_PAGE = 500;
const MAX_PER_TICK = 24;
const CONCURRENCY = 6;
const AI_TIMEOUT_MS = 120_000;

export const SHORT_DESCRIPTION_SCHEMA = {
  type: "object",
  properties: { short_description: { type: "string", maxLength: SHORT_DESCRIPTION_MAX_CHARS } },
  required: ["short_description"],
  additionalProperties: false,
};

export function validateShortDescription(value: Record<string, unknown>): string {
  const raw = value.short_description;
  if (typeof raw !== "string") throw new Error("short_description is required");
  const text = raw.replace(/\s+/g, " ").replace(/^["'\s]+|["'.\s]+$/g, "").trim();
  if (!text) throw new Error("short_description is empty");
  if (text.length > SHORT_DESCRIPTION_MAX_CHARS) throw new Error(`short_description exceeds ${SHORT_DESCRIPTION_MAX_CHARS} characters`);
  return text;
}

export function buildShortDescriptionMessages(fullDescription: string): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You write very short product labels for a home décor design library. " +
        "Each label is shown on a small card under the licensor and property names.",
    },
    {
      role: "user",
      content:
        `Shorten this item description to a display label of 2 to 6 words and at most ${SHORT_DESCRIPTION_MAX_CHARS} characters.\n` +
        "Keep the product type and the main subject or character. Drop licensor, brand and property names, " +
        "dimensions, sizes, quantities, SKUs and construction codes. Use Title Case. No trailing punctuation.\n" +
        "Examples:\n" +
        '- "Peanuts Printed MDF Wall Plaque Snoopy Happy Easter 14x14\\" x9mm" -> "Snoopy Happy Easter Plaque"\n' +
        '- "Marvel canvas with gel gift set Retro comics characters 4 x 10x13\\"" -> "Retro Comics Canvas Set"\n' +
        '- "NBC Jurassic Park Framed MDF with gel Dino Size Chart Knowledge Poster 14x20\\"" -> "Dino Size Chart Framed Print"\n\n' +
        `Item description: ${fullDescription}`,
    },
  ];
}

const META_CAPABILITIES = (model: string): ModelCapabilities => ({
  modelId: model,
  imageInput: false,
  tools: true,
  toolChoice: true,
  toolChoiceModes: ["auto"],
  structuredOutputs: true,
  jsonObject: true,
  prefer: ["json_schema", "json_object", "tool_auto"],
  source: "override",
  fetchedAt: new Date().toISOString(),
});

type Writer = { model: string; shorten: (fullDescription: string) => Promise<string> };

/** Primary and backup writer models from AI_TASK_MODELS (blank → DeepSeek V4.1 Flash 1017). */
export function pickShortDescriptionModels(models: Record<string, unknown> | null | undefined): { primary: string; fallback: string } {
  const read = (key: string) => (typeof models?.[key] === "string" ? (models[key] as string).trim() : "");
  const primary = read(SHORT_DESCRIPTION_TASK_KEY) || DEFAULT_SHORT_DESCRIPTION_MODEL;
  return { primary, fallback: read(SHORT_DESCRIPTION_FALLBACK_TASK_KEY) || DEFAULT_SHORT_DESCRIPTION_MODEL };
}

export function parseShortDescriptionReply(content: string): string {
  const parsed = parseStructuredJson(content);
  if (!parsed) throw new Error("reply is not JSON");
  return validateShortDescription(parsed);
}

async function buildWriter(model: string): Promise<Writer | string> {
  const messages = buildShortDescriptionMessages("");
  if (isSubqDirectModel(model)) {
    const apiKey = await getSubqApiKey();
    if (!apiKey) return "No SubQ API key configured in Settings";
    return {
      model,
      shorten: async (fullDescription) => {
        const user = buildShortDescriptionMessages(fullDescription)[1].content as string;
        const { content } = await subqChat({
          apiKey, model, system: messages[0].content as string,
          user: `${user}
Reply with only JSON: {"short_description": "..."}`,
          reasoningEffort: "low", timeoutMs: AI_TIMEOUT_MS, maxRetries: 1,
        });
        return parseShortDescriptionReply(content);
      },
    };
  }
  const directMeta = isMetaDirectModel(model);
  // The chat transport loads a centrally routed key. Catalog requests receive only an OpenRouter key.
  const routed = await centralRouteKey(model);
  const apiKey = routed ? "" : directMeta ? await getMetaApiKey() : await getOpenRouterApiKey();
  if (!(routed ? routed.apiKey : apiKey)) {
    const provider = routed?.provider ?? (directMeta ? "meta" : "openrouter");
    return new CentralAiKeyUnavailableError(provider, await getCentralKeyStatus(provider)).message;
  }
  const capabilities = directMeta ? META_CAPABILITIES(model) : await getRuntimeModelCapabilities(apiKey, model);
  return {
    model,
    shorten: async (fullDescription) => (await executeStructuredOutput({
      apiKey,
      model,
      messages: buildShortDescriptionMessages(fullDescription),
      schemaName: "short_description",
      schema: SHORT_DESCRIPTION_SCHEMA,
      capabilities,
      timeoutMs: AI_TIMEOUT_MS,
      maxTokens: directMeta ? 200 : 1000,
      taskScopes: directMeta ? undefined : ["text"],
      completion: directMeta ? metaChatCompletion : undefined,
      isTerminalError: directMeta ? isTerminalMetaModelApiError : undefined,
      validate: validateShortDescription,
    })).value,
  };
}

async function loadTaskModels(): Promise<Record<string, unknown> | null> {
  const { data, error } = await db().from("admin_config").select("value").eq("key", "AI_TASK_MODELS").maybeSingle();
  if (error) throw new Error(`Could not read AI_TASK_MODELS: ${error.message}`);
  const value = data?.value as Record<string, unknown> | null;
  return value && typeof value === "object" && "value" in value && typeof value.value === "object" ? (value.value as Record<string, unknown>) : value;
}

type GroupRow = {
  id: string;
  item_description: string | null;
  item_short_description_source: string | null;
  item_short_description_input: string | null;
};

export function isStale(row: GroupRow): boolean {
  return !!row.item_description?.trim() &&
    row.item_short_description_source !== "manual" &&
    row.item_short_description_input !== row.item_description;
}

export async function handleShortenItemDescriptions(opState: OpState): Promise<BatchResult> {
  const client = db();
  let taskModels: Record<string, unknown> | null;
  try { taskModels = await loadTaskModels(); }
  catch (e) {
    // Never guess the writer: a failed settings read would pick the wrong model.
    return { ok: false, done: false, error: e instanceof Error ? e.message : String(e), error_code: "dependency_timeout" };
  }
  const { primary, fallback } = pickShortDescriptionModels(taskModels);
  const primaryWriter = await buildWriter(primary).catch((e) => {
    if (isModelNotInPoolError(e)) throw e;
    return e instanceof Error ? e.message : String(e);
  });
  const fallbackWriter = fallback === primary ? null : await buildWriter(fallback).catch((e) => String(e));
  const backup = fallbackWriter && typeof fallbackWriter !== "string" ? fallbackWriter : null;
  if (typeof primaryWriter === "string" && !backup) return { ok: false, done: false, error: primaryWriter };
  const writers = [primaryWriter, backup].filter((w): w is Writer => !!w && typeof w !== "string");

  // Cursor is the last style_groups.id examined (uuid order). 0/empty = start.
  let after = typeof opState.cursor === "string" && opState.cursor.length > 0 ? opState.cursor : null;
  const stale: GroupRow[] = [];
  let scanned = 0;
  let exhausted = false;

  while (stale.length < MAX_PER_TICK) {
    let query = client
      .from("style_groups")
      .select("id, item_description, item_short_description_source, item_short_description_input")
      .eq("item_description_source", "coldlion")
      .not("item_description", "is", null)
      .order("id", { ascending: true })
      .limit(SCAN_PAGE);
    if (after) query = query.gt("id", after);
    const { data, error } = await query;
    if (error) return { ok: false, done: false, error: error.message };
    const rows = (data ?? []) as GroupRow[];
    scanned += rows.length;
    for (const row of rows) {
      after = row.id;
      if (isStale(row)) {
        stale.push(row);
        if (stale.length >= MAX_PER_TICK) break;
      }
    }
    if (rows.length < SCAN_PAGE && stale.length < MAX_PER_TICK) { exhausted = true; break; }
  }

  let shortened = 0;
  let failed = 0;
  const failureSamples: Array<{ id: string; error: string }> = [];

  let terminalError: string | null = null;
  let poolRefusal: string | null = null;
  for (let i = 0; i < stale.length && !terminalError && !poolRefusal; i += CONCURRENCY) {
    await Promise.all(stale.slice(i, i + CONCURRENCY).map(async (row) => {
      const input = row.item_description as string;
      try {
        let short = "";
        let model = "";
        let lastError: unknown = null;
        for (const writer of writers) {
          try { short = await writer.shorten(input); model = writer.model; break; }
          catch (e) {
            if (isModelNotInPoolError(e)) throw e;
            lastError = e;
            if (writer !== writers[writers.length - 1]) logger.warn("shorten-item-descriptions: primary failed, trying backup", { style_group_id: row.id, model: writer.model, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
          }
        }
        if (!model) throw lastError ?? new Error("no writer available");
        const { error } = await client
          .from("style_groups")
          .update({
            item_short_description: short,
            item_short_description_source: "ai",
            item_short_description_input: input,
            item_short_description_model: model,
            item_short_description_at: new Date().toISOString(),
          })
          .eq("id", row.id)
          .eq("item_description", input)
          .or("item_short_description_source.is.null,item_short_description_source.neq.manual");
        if (error) throw new Error(error.message);
        shortened++;
      } catch (e) {
        failed++;
        const msg = e instanceof Error ? e.message : String(e);
        failureSamples.push({ id: row.id, error: msg.slice(0, 300) });
        logger.warn("shorten-item-descriptions: failed", { style_group_id: row.id, error: msg.slice(0, 300) });
        if (isModelNotInPoolError(e)) poolRefusal = msg.slice(0, 300);
        else if (isTerminalMetaModelApiError(e)) terminalError = msg.slice(0, 300);
      }
    }));
  }

  if (poolRefusal) return { ok: false, done: false, shortened, failed, error: poolRefusal };

  // The Muse contributor endpoint has provider-side outage windows (503, then 404
  // model_not_found for a valid id; popcre/ai-devops#683) that clear on their own.
  // Report them as a transient gateway interruption so the operation auto-resumes
  // from its cursor with backoff instead of failing the whole backfill.
  if (terminalError) {
    return {
      ok: false, done: false, shortened, failed,
      error: `503 provider unavailable — Muse contributor outage, will auto-resume: ${terminalError}`,
    };
  }

  return {
    ok: true,
    done: exhausted,
    nextOffset: exhausted ? null : after,
    shortened,
    failed,
    scanned,
    failure_samples: failureSamples,
  };
}
