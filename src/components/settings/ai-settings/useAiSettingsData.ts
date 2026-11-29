import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAdminApi } from "@/hooks/useAdminApi";
import {
  SCALEDOWN_SUMMARIZE_CATALOG_MODEL,
  type AiCatalogModel,
} from "@/lib/ai-model-catalog";
import { type AiModelKeyField } from "@/lib/ai-model-config-save";
import {
  normalizeAiModelPool,
  preserveCatalogOnWarning,
  type AiModelPool,
} from "@/lib/ai-model-options";
import { hasUnavailableOpenRouterPricing, type OpenRouterPricing } from "@/lib/openrouter-pricing";
import { AI_PROVIDERS } from "./ai-features-registry";

export type CatalogVisionModel = AiCatalogModel & {
  id: string;
  name: string;
  supportsTools: boolean;
  supportsStructuredOutputs: boolean;
  supportsResponseFormat: boolean;
  toolChoiceModes: string[];
  inputModalities: string[];
};

const CONFIG_KEYS = [
  "AI_MODELS",
  "AI_TASK_MODELS",
  "AI_MODEL_DISPLAY_NAMES",
  "AI_MODEL_POOL",
  "PDF_EXTRACTION_CONFIG",
  "OPENAI_ROUTE",
  "OPENROUTER_API_KEY",
  "GOOGLE_AI_API_KEY",
  "META_API_KEY",
  "SCALEDOWN_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
] as const;

function unwrap(value: unknown): unknown {
  if (value && typeof value === "object" && "value" in value) {
    return (value as { value: unknown }).value;
  }
  return value;
}

/** Shared config and live model-catalog state for Settings → AI Settings. */
export function useAiSettingsData() {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const {
    data: configData,
    isLoading: loadingConfig,
    error: configError,
  } = useQuery({
    queryKey: ["admin-config", ...CONFIG_KEYS],
    queryFn: () => call("get-config", { keys: [...CONFIG_KEYS] }),
    staleTime: 30_000,
  });

  const cfg = configData?.config ?? {};

  const configuredKeys = useMemo(() => {
    const result: Record<AiModelKeyField, boolean> = {
      openRouterKey: false,
      googleKey: false,
      metaKey: false,
      scaleDownKey: false,
      anthropicKey: false,
      openaiKey: false,
    };
    for (const provider of AI_PROVIDERS) {
      result[provider.keyField] = (cfg[provider.configKey] as { configured?: unknown } | undefined)?.configured === true;
    }
    return result;
  }, [cfg]);

  const openRouterRevision = (cfg.OPENROUTER_API_KEY as { updated_at?: unknown } | undefined)?.updated_at;
  const openRouterFingerprint = typeof openRouterRevision === "string" ? openRouterRevision : "unset";
  const googleRevision = (cfg.GOOGLE_AI_API_KEY as { updated_at?: unknown } | undefined)?.updated_at;
  const googleFingerprint = typeof googleRevision === "string" ? googleRevision : "unset";
  const modelQueryKey = useMemo(
    () => ["vision-models", openRouterFingerprint, googleFingerprint] as const,
    [openRouterFingerprint, googleFingerprint],
  );

  const {
    data: visionCatalog,
    isFetching: fetchingModels,
    isLoading: loadingModels,
    error: modelsError,
    refetch: refetchModels,
  } = useQuery<{ models: CatalogVisionModel[]; warning?: string | null }>({
    queryKey: modelQueryKey,
    enabled: !!configData,
    queryFn: async () => {
      const data = await call("get-openrouter-vision-models");
      const items = (data?.models ?? []) as Array<{
        id: string;
        name?: string;
        supports_tools?: boolean;
        supports_structured_outputs?: boolean;
        supports_response_format?: boolean;
        tool_choice_modes?: string[];
        input_modalities?: string[];
        image_input?: boolean | null;
        context_length?: number | null;
        capability_source?: string;
        pricing?: OpenRouterPricing;
      }>;
      const incoming: CatalogVisionModel[] = items
        .filter((m) => !hasUnavailableOpenRouterPricing(m.pricing))
        .map((m) => ({
          id: m.id,
          name: m.name ?? m.id,
          supportsTools: m.supports_tools === true,
          supportsStructuredOutputs: m.supports_structured_outputs === true,
          supportsResponseFormat: m.supports_response_format === true,
          toolChoiceModes: m.tool_choice_modes ?? [],
          inputModalities: m.input_modalities ?? [],
          imageInput:
            m.image_input ??
            ((m.input_modalities ?? []).includes("image")
              ? true
              : (m.input_modalities ?? []).length
                ? false
                : null),
          contextLength: m.context_length ?? null,
          capabilitySource: m.capability_source,
          pricing: m.pricing,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
      const warning = typeof data?.catalog_warning === "string" ? data.catalog_warning : null;
      const previous = queryClient.getQueryData<{ models: CatalogVisionModel[] }>(modelQueryKey)?.models;
      return { models: preserveCatalogOnWarning(previous, incoming, warning), warning };
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const catalogModels = useMemo<CatalogVisionModel[]>(() => {
    const base = visionCatalog?.models ?? [];
    if (base.some((m) => m.id === SCALEDOWN_SUMMARIZE_CATALOG_MODEL.id)) return base;
    const scaledown: CatalogVisionModel = {
      id: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.id,
      name: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.name,
      supportsTools: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.supportsTools,
      supportsStructuredOutputs: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.supportsStructuredOutputs,
      supportsResponseFormat: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.supportsResponseFormat,
      toolChoiceModes: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.toolChoiceModes,
      inputModalities: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.inputModalities,
      imageInput: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.imageInput,
      contextLength: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.contextLength,
      pricing: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.pricing,
      capabilitySource: SCALEDOWN_SUMMARIZE_CATALOG_MODEL.capabilitySource,
    };
    return [...base, scaledown].sort((a, b) => a.id.localeCompare(b.id));
  }, [visionCatalog]);

  const savedModelPool: AiModelPool = useMemo(
    () => normalizeAiModelPool(unwrap(cfg.AI_MODEL_POOL)),
    [cfg.AI_MODEL_POOL],
  );

  const savedTaskModels = useMemo(() => {
    const raw = unwrap(cfg.AI_TASK_MODELS);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, string>) : {};
  }, [cfg.AI_TASK_MODELS]);

  const savedDisplayNames = useMemo(() => {
    const raw = unwrap(cfg.AI_MODEL_DISPLAY_NAMES);
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, string>) : {};
  }, [cfg.AI_MODEL_DISPLAY_NAMES]);

  const savedPdfVisionModel = useMemo(() => {
    const raw = unwrap(cfg.PDF_EXTRACTION_CONFIG);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "";
    const val = (raw as Record<string, unknown>).ai_vision_model_id;
    return typeof val === "string" ? val : "";
  }, [cfg.PDF_EXTRACTION_CONFIG]);

  const savedModelsJson = useMemo(() => {
    const raw = unwrap(cfg.AI_MODELS);
    return raw ? JSON.stringify(raw, null, 2) : "";
  }, [cfg.AI_MODELS]);

  // OpenAI models go straight to OpenAI unless this is explicitly "openrouter".
  const openAiDirect = String(unwrap(cfg.OPENAI_ROUTE) ?? "").toLowerCase() !== "openrouter";

  const refreshCatalog = useCallback(async () => {
    const toastId = toast.loading("Downloading latest model lists…");
    try {
      const result = await refetchModels();
      if (result.error) throw result.error;
      toast.success(`Model lists updated (${result.data?.models.length ?? 0} models)`, { id: toastId });
    } catch (e) {
      toast.error(`Failed to download model lists: ${(e as Error).message}`, { id: toastId });
    }
  }, [refetchModels]);

  return {
    configLoaded: !!configData,
    loadingConfig,
    configError,
    configuredKeys,
    savedModelPool,
    savedTaskModels,
    savedDisplayNames,
    savedPdfVisionModel,
    savedModelsJson,
    openAiDirect,
    catalogModels,
    catalogWarning: visionCatalog?.warning ?? null,
    loadingModels,
    fetchingModels,
    modelsError,
    refreshCatalog,
  };
}
