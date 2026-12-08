import { unpooledAssignments } from "../../supabase/functions/_shared/model-pool-core";
import { modelAllowedForTask, normalizeAiModelPool, sameAiModelPool, type AiModelPool } from "./ai-model-options";

export type AdminApiCall = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<AdminApiResponse>;

interface AdminApiResponse {
  ok?: boolean;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AiModelConfigDraft {
  modelsJson: string;
  taskModels: Record<string, string>;
  savedTaskModels?: Record<string, string>;
  displayNames: Record<string, string>;
  modelPool: AiModelPool;
  openRouterKey: string;
  googleKey: string;
  metaKey: string;
  scaleDownKey: string;
  anthropicKey: string;
  openaiKey: string;
  configuredKeys?: Partial<Record<AiModelKeyField, boolean>>;
  clearKeys?: AiModelKeyField[];
}

export type AiModelKeyField = "openRouterKey" | "googleKey" | "metaKey" | "scaleDownKey" | "anthropicKey" | "openaiKey";

export const AI_KEY_CONFIG_NAMES: Record<AiModelKeyField, string> = {
  openRouterKey: "OPENROUTER_API_KEY",
  googleKey: "GOOGLE_AI_API_KEY",
  metaKey: "META_API_KEY",
  scaleDownKey: "SCALEDOWN_API_KEY",
  anthropicKey: "ANTHROPIC_API_KEY",
  openaiKey: "OPENAI_API_KEY",
};

const KEY_ROWS: ReadonlyArray<[AiModelKeyField, string]> = Object.entries(AI_KEY_CONFIG_NAMES) as Array<[AiModelKeyField, string]>;

/** Key-order-independent equality: jsonb does not preserve object key order. */
export function sameTaskModels(stored: unknown, expected: Record<string, string>): boolean {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return false;
  const storedEntries = Object.entries(stored as Record<string, unknown>);
  const expectedKeys = Object.keys(expected);
  return storedEntries.length === expectedKeys.length
    && storedEntries.every(([key, value]) => Object.prototype.hasOwnProperty.call(expected, key) && expected[key] === value);
}

function unwrapConfigValue(value: unknown): unknown {
  if (value && typeof value === "object" && "value" in value) {
    return (value as { value: unknown }).value;
  }
  return value;
}

export async function saveAiModelPool(
  call: AdminApiCall,
  pool: AiModelPool,
): Promise<AdminApiResponse> {
  const expectedModelPool = normalizeAiModelPool(pool);
  await call("set-config", { entries: { AI_MODEL_POOL: expectedModelPool } });

  const confirmed = await call("get-config", { keys: ["AI_MODEL_POOL"] });
  const storedModelPool = unwrapConfigValue(confirmed?.config?.AI_MODEL_POOL) ?? {};
  if (!sameAiModelPool(storedModelPool, expectedModelPool)) {
    throw new Error("Model Pool was not persisted. Please retry.");
  }
  return confirmed;
}

function validateTaskModelsForSave(
  expectedTaskModels: Record<string, string>,
  options: {
    savedTaskModels?: Record<string, string>;
    googleKeyWillBeConfigured: boolean;
    metaKeyWillBeConfigured: boolean;
    clearingMetaKey?: boolean;
    modelPool?: AiModelPool;
  },
) {
  if (options.modelPool !== undefined) {
    const bad = unpooledAssignments(expectedTaskModels, options.modelPool);
    if (bad.length) {
      throw new Error(`Not in the Model Pool: ${bad.map(([task, model]) => `${task} = ${model}`).join(", ")}. Tick it in Step 1 · Model Pool first.`);
    }
  }
  for (const [taskKey, modelId] of Object.entries(expectedTaskModels)) {
    const selectionChanged = modelId !== (options.savedTaskModels?.[taskKey] ?? "");
    if (selectionChanged && !modelAllowedForTask(modelId, taskKey, taskKey.endsWith("_fallback"))) {
      throw new Error("This provider-specific model is not supported for that task. Direct Gemini Batch is only available for primary Image Tagging; ScaleDown is only available for PDF Text Extraction.");
    }
  }
  const primaryVision = expectedTaskModels.vision_tagging?.trim() ?? "";
  if (primaryVision.startsWith("google-direct/") && primaryVision.endsWith(":batch") && !options.googleKeyWillBeConfigured) {
    throw new Error("Save a Google AI API key before selecting Direct Gemini Batch.");
  }
  const selectsMetaDirect = Object.values(expectedTaskModels).some((model) =>
    typeof model === "string" && model.trim().startsWith("meta-direct/")
  );
  const changesToMetaDirect = Object.entries(expectedTaskModels).some(([taskKey, model]) =>
    typeof model === "string"
      && model.trim().startsWith("meta-direct/")
      && model.trim() !== (options.savedTaskModels?.[taskKey] ?? "").trim()
  );
  if ((changesToMetaDirect && !options.metaKeyWillBeConfigured) || (selectsMetaDirect && options.clearingMetaKey)) {
    throw new Error("Save a Meta Model API key before selecting a Meta Direct model.");
  }
}

export async function saveAiProviderKey(
  call: AdminApiCall,
  options: {
    field: AiModelKeyField;
    value: string;
    clear?: boolean;
    savedTaskModels?: Record<string, string>;
  },
): Promise<AdminApiResponse> {
  const clear = options.clear === true;
  const trimmed = options.value.trim();
  if (!clear && !trimmed) {
    throw new Error("Enter an API key before saving.");
  }
  if (clear && options.field === "googleKey") {
    const primaryVision = options.savedTaskModels?.vision_tagging?.trim() ?? "";
    if (primaryVision.startsWith("google-direct/") && primaryVision.endsWith(":batch")) {
      throw new Error("Select a different Image Tagging model before clearing the Google AI API key.");
    }
  }
  if (clear && options.field === "metaKey") {
    const usesMetaDirect = Object.values(options.savedTaskModels ?? {}).some(
      (model) => typeof model === "string" && model.trim().startsWith("meta-direct/"),
    );
    if (usesMetaDirect) {
      throw new Error("Select a different model before clearing the Meta Model API key.");
    }
  }

  const configKey = AI_KEY_CONFIG_NAMES[options.field];
  await call("set-config", { entries: { [configKey]: clear ? "" : trimmed } });

  const confirmed = await call("get-config", { keys: [configKey] });
  const stored = confirmed?.config?.[configKey] as { configured?: unknown } | undefined;
  if (stored?.configured !== !clear) {
    throw new Error(clear ? "An API key was not cleared. Please retry." : "An API key change was not persisted. Please retry.");
  }
  return confirmed;
}

export async function saveAiTaskModels(
  call: AdminApiCall,
  options: {
    nextTaskModels: Record<string, string>;
    savedTaskModels?: Record<string, string>;
    configuredKeys?: Partial<Record<AiModelKeyField, boolean>>;
    modelPool?: AiModelPool;
  },
): Promise<AdminApiResponse> {
  const expectedTaskModels = { ...options.nextTaskModels };
  validateTaskModelsForSave(expectedTaskModels, {
    modelPool: options.modelPool,
    savedTaskModels: options.savedTaskModels,
    googleKeyWillBeConfigured: options.configuredKeys?.googleKey === true,
    metaKeyWillBeConfigured: options.configuredKeys?.metaKey === true,
  });

  await call("set-config", { entries: { AI_TASK_MODELS: expectedTaskModels } });

  const confirmed = await call("get-config", { keys: ["AI_TASK_MODELS"] });
  const storedTaskModels = unwrapConfigValue(confirmed?.config?.AI_TASK_MODELS) ?? {};
  if (!sameTaskModels(storedTaskModels, expectedTaskModels)) {
    throw new Error("AI model selection was not persisted. Please retry.");
  }
  return confirmed;
}

export async function savePdfSampleVisionModel(
  call: AdminApiCall,
  modelId: string,
): Promise<AdminApiResponse> {
  const trimmed = modelId.trim();
  if (trimmed && !modelAllowedForTask(trimmed, "pdf_extraction")) {
    throw new Error("This provider-specific model is not supported for PDF Text Sample Vision.");
  }
  await call("set-config", { entries: { PDF_EXTRACTION_CONFIG: { ai_vision_model_id: trimmed } } });

  const confirmed = await call("get-config", { keys: ["PDF_EXTRACTION_CONFIG"] });
  const stored = unwrapConfigValue(confirmed?.config?.PDF_EXTRACTION_CONFIG) as Record<string, unknown> | null | undefined;
  if ((stored?.ai_vision_model_id ?? "") !== trimmed) {
    throw new Error("PDF sample vision model was not persisted. Please retry.");
  }
  return confirmed;
}

export async function saveAgentModelCatalog(
  call: AdminApiCall,
  modelsJson: string,
): Promise<AdminApiResponse> {
  let models: unknown;
  try {
    models = modelsJson.trim() ? JSON.parse(modelsJson) : [];
  } catch {
    throw new Error("Invalid JSON in AI Models");
  }
  await call("set-config", { entries: { AI_MODELS: models } });

  const confirmed = await call("get-config", { keys: ["AI_MODELS"] });
  const stored = unwrapConfigValue(confirmed?.config?.AI_MODELS);
  if (JSON.stringify(stored ?? []) !== JSON.stringify(models)) {
    throw new Error("Agent model catalog was not persisted. Please retry.");
  }
  return confirmed;
}

export async function saveAiModelConfig(
  call: AdminApiCall,
  draft: AiModelConfigDraft,
): Promise<AdminApiResponse> {
  let models: unknown;
  try {
    models = draft.modelsJson.trim() ? JSON.parse(draft.modelsJson) : [];
  } catch {
    throw new Error("Invalid JSON in AI Models");
  }

  // The click handler passes a snapshot so a later React render cannot change
  // which task-model selection is sent while the request is in flight.
  const expectedTaskModels = { ...draft.taskModels };
  const expectedModelPool = normalizeAiModelPool(draft.modelPool);
  const clearKeys = new Set(draft.clearKeys ?? []);
  const googleKeyWillBeConfigured = !clearKeys.has("googleKey")
    && (draft.googleKey.trim().length > 0 || draft.configuredKeys?.googleKey === true);
  const metaKeyWillBeConfigured = !clearKeys.has("metaKey")
    && (draft.metaKey.trim().length > 0 || draft.configuredKeys?.metaKey === true);
  validateTaskModelsForSave(expectedTaskModels, {
    savedTaskModels: draft.savedTaskModels,
    googleKeyWillBeConfigured,
    metaKeyWillBeConfigured,
    clearingMetaKey: clearKeys.has("metaKey"),
  });
  const entries: Record<string, unknown> = {
    AI_MODELS: models,
    AI_TASK_MODELS: expectedTaskModels,
    AI_MODEL_DISPLAY_NAMES: { ...draft.displayNames },
    AI_MODEL_POOL: expectedModelPool,
  };
  const expectedKeys: Record<string, boolean> = {};
  for (const [field, row] of KEY_ROWS) {
    const value = draft[field].trim();
    const shouldWrite = clearKeys.has(field) || value.length > 0;
    if (shouldWrite) {
      entries[row] = clearKeys.has(field) ? "" : value;
      expectedKeys[row] = !clearKeys.has(field);
    }
  }

  await call("set-config", { entries });

  // Do not report success from the write response alone. Read the authoritative
  // values back through the same admin contract and prove the selected models
  // and every changed (including cleared) key are what production stored.
  const confirmed = await call("get-config", { keys: ["AI_TASK_MODELS", "AI_MODEL_POOL", ...Object.keys(expectedKeys)] });
  const storedTaskModels = unwrapConfigValue(confirmed?.config?.AI_TASK_MODELS) ?? {};
  if (!sameTaskModels(storedTaskModels, expectedTaskModels)) {
    throw new Error("AI model selection was not persisted. Please retry.");
  }
  const storedModelPool = unwrapConfigValue(confirmed?.config?.AI_MODEL_POOL) ?? {};
  if (!sameAiModelPool(storedModelPool, expectedModelPool)) {
    throw new Error("Model Pool was not persisted. Please retry.");
  }
  for (const [row, value] of Object.entries(expectedKeys)) {
    const stored = confirmed?.config?.[row] as { configured?: unknown } | undefined;
    if (stored?.configured !== value) {
      throw new Error(value ? "An API key change was not persisted. Please retry." : "An API key was not cleared. Please retry.");
    }
  }

  return confirmed;
}
