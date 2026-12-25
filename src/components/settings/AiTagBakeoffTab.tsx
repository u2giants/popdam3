import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Check, Loader2, Play, RefreshCw, Trophy } from "lucide-react";
import { toast } from "sonner";
import { useAdminApi } from "@/hooks/useAdminApi";
import { usePersistentOperation } from "@/hooks/usePersistentOperation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { formatOpenRouterPricing, hasUnavailableOpenRouterPricing, type OpenRouterPricing } from "@/lib/openrouter-pricing";
import { catalogWarningOf, includeCurrentModel, modelAllowedForTask, modelInPool, normalizeAiModelPool, preserveCatalogOnWarning, SCALEDOWN_SUMMARIZE_MODEL } from "@/lib/ai-model-options";

const SLOTS = ["a", "b", "c", "d", "e"] as const;
type Slot = typeof SLOTS[number];
type Field = "tags" | "description" | "characters" | "property";

type VisionModel = {
  id: string;
  name: string;
  supports_tools?: boolean;
  supports_structured_outputs?: boolean;
  supports_response_format?: boolean;
  tool_choice_modes?: string[];
  architecture?: { input_modalities?: string[] };
  pricing?: OpenRouterPricing | null;
};

// Direct (non-OpenRouter) models only the bake-off worker can call.
// The worker's scaledown.ts handles "scaledown/" ids with SCALEDOWN_API_KEY.
const BAKEOFF_ONLY_MODELS: VisionModel[] = [
  {
    ...SCALEDOWN_SUMMARIZE_MODEL,
    architecture: { input_modalities: ["text", "image"] },
    pricing: { prompt: "0.00000005", completion: "0" },
  },
];

type OpenRouterModelResponse = {
  id: string;
  name?: string;
  supported_parameters?: string[];
  architecture?: { input_modalities?: string[] };
  pricing?: OpenRouterPricing | null;
};

type BakeoffRun = {
  id: string;
  name: string;
  status: string;
  model_a: string;
  model_b: string;
  model_c: string;
  model_d?: string | null;
  model_e?: string | null;
  sample_size: number;
  created_at: string;
  completed_at: string | null;
};

type BakeoffAsset = {
  id: string;
  filename: string | null;
  relative_path: string | null;
  thumbnail_url: string | null;
};

type BakeoffResult = {
  id: string;
  run_id: string;
  asset_id: string;
  model_slot: Slot;
  model_id: string;
  status: string;
  tags: string[];
  ai_description: string | null;
  character_names: string[];
  property_name: string | null;
  latency_ms: number | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cost_usd: string | number | null;
  raw_output?: Record<string, unknown> | null;
  error_message: string | null;
};

type BakeoffReview = {
  id: string;
  run_id: string;
  asset_id: string;
  field: Field | "overall";
  winner_slot: Slot | null;
  scores?: Record<string, unknown> | null;
  notes: string | null;
};

const FIELD_LABELS: Record<Field, string> = {
  tags: "Tags",
  description: "Description",
  characters: "Characters",
  property: "Property",
};

const SLOT_LABELS: Record<Slot, string> = { a: "Model A", b: "Model B", c: "Model C", d: "Model D", e: "Model E" };

function fmtModel(id: string) {
  return id.split("/").pop() ?? id;
}

function supportsImageTaggingContract(model: VisionModel) {
  return (
    (model.supports_tools === true || model.supports_structured_outputs === true || model.supports_response_format === true) &&
    !hasUnavailableOpenRouterPricing(model.pricing) &&
    Array.isArray(model.architecture?.input_modalities) &&
    model.architecture.input_modalities.includes("image")
  );
}

function runModelId(run: BakeoffRun, slot: Slot) {
  return run[`model_${slot}` as keyof Pick<BakeoffRun, "model_a" | "model_b" | "model_c" | "model_d" | "model_e">] ?? "";
}

function runSlots(run: BakeoffRun | undefined): Slot[] {
  if (!run) return SLOTS.slice();
  return SLOTS.filter((slot) => !!runModelId(run, slot));
}

function formatTokens(value: number | null | undefined) {
  return typeof value === "number" ? value.toLocaleString() : "n/a";
}

function formatCost(value: string | number | null | undefined) {
  if (value === null || value === undefined) return "n/a";
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return "n/a";
  if (parsed === 0) return "$0";
  if (parsed < 0.0001) return `$${parsed.toFixed(6)}`;
  if (parsed < 0.01) return `$${parsed.toFixed(5)}`;
  return `$${parsed.toFixed(4)}`;
}

function formatLatency(ms: number | null | undefined) {
  return typeof ms === "number" ? `${Math.round(ms / 100) / 10}s` : "pending";
}

function resultProvider(result: BakeoffResult | undefined) {
  const provider = result?.raw_output?._popdam_provider;
  if (!provider || typeof provider !== "object") return "unknown";
  const info = provider as Record<string, unknown>;
  const providerName = typeof info.provider === "string" && info.provider ? info.provider : "";
  const endpointName = typeof info.endpoint === "string" && info.endpoint ? info.endpoint : "";
  if (providerName && endpointName && providerName !== endpointName) return `${providerName} / ${endpointName}`;
  if (providerName || endpointName) return providerName || endpointName;
  const routerMetadata = info.routerMetadata && typeof info.routerMetadata === "object"
    ? info.routerMetadata as Record<string, unknown>
    : null;
  const endpoints = routerMetadata?.endpoints && typeof routerMetadata.endpoints === "object"
    ? (routerMetadata.endpoints as Record<string, unknown>).available
    : null;
  const selectedEndpoint = Array.isArray(endpoints)
    ? endpoints.find((endpoint) => endpoint && typeof endpoint === "object" && (endpoint as Record<string, unknown>).selected === true) as Record<string, unknown> | undefined
    : undefined;
  if (selectedEndpoint) {
    const selectedProvider = typeof selectedEndpoint.provider === "string" ? selectedEndpoint.provider : "";
    const selectedModel = typeof selectedEndpoint.model === "string" ? selectedEndpoint.model : "";
    if (selectedProvider && selectedModel) return `${selectedProvider} / ${selectedModel}`;
    if (selectedProvider || selectedModel) return selectedProvider || selectedModel;
  }
  const attempts = Array.isArray(routerMetadata?.attempts) ? routerMetadata.attempts : [];
  const successfulAttempt = attempts.find((attempt) => {
    if (!attempt || typeof attempt !== "object") return false;
    const status = (attempt as Record<string, unknown>).status;
    return typeof status === "number" && status >= 200 && status < 300;
  }) as Record<string, unknown> | undefined;
  if (successfulAttempt) {
    const attemptProvider = typeof successfulAttempt.provider === "string" ? successfulAttempt.provider : "";
    const attemptModel = typeof successfulAttempt.model === "string" ? successfulAttempt.model : "";
    if (attemptProvider && attemptModel) return `${attemptProvider} / ${attemptModel}`;
    if (attemptProvider || attemptModel) return attemptProvider || attemptModel;
  }
  if (typeof routerMetadata?.summary === "string" && routerMetadata.summary) return routerMetadata.summary;
  return (
    (typeof info.model === "string" && info.model) ||
    (typeof info.generationId === "string" && info.generationId.slice(0, 12)) ||
    "unknown"
  );
}

function resultEndpointTitle(result: BakeoffResult | undefined) {
  const provider = result?.raw_output?._popdam_provider;
  if (!provider || typeof provider !== "object") return "No provider metadata captured";
  return JSON.stringify(provider, null, 2);
}

function outputModeLabel(result: BakeoffResult | undefined) {
  const mode = result?.raw_output?._popdam_output_mode;
  const retries = result?.raw_output?._popdam_retry_count;
  const suffix = typeof retries === "number" && retries > 0 ? ` +${retries} retry` : "";
  return typeof mode === "string" ? `${mode}${suffix}` : "n/a";
}

function providerPatterns(results: BakeoffResult[]) {
  const map = new Map<string, { model: string; provider: string; succeeded: number; failed: number }>();
  for (const result of results) {
    const provider = resultProvider(result);
    const key = `${result.model_id}||${provider}`;
    const entry = map.get(key) ?? { model: result.model_id, provider, succeeded: 0, failed: 0 };
    if (result.status === "succeeded") entry.succeeded++;
    if (result.status === "failed") entry.failed++;
    map.set(key, entry);
  }
  return [...map.values()]
    .filter((entry) => entry.succeeded > 0 || entry.failed > 0)
    .sort((a, b) => (b.failed - a.failed) || (b.succeeded - a.succeeded) || a.model.localeCompare(b.model));
}

/**
 * Bake-off tags are search terms only. Categories live in raw_output and must
 * not be printed beside the tag.
 */
const TAG_CATEGORY_SUFFIX = /\s*\((?:file_type|view|scene|color|visible_content|technique|other|legacy_unscoped|product_type|theme|style|occasion|audience)\)\s*$/i;

function displayTagText(tag: string): string {
  return tag.replace(TAG_CATEGORY_SUFFIX, "").trim();
}

export function structuredTagSummary(result: Pick<BakeoffResult, "tags" | "raw_output">): string {
  const structured = result.raw_output?.asset_tags;
  if (Array.isArray(structured) && structured.length > 0) {
    const tags = structured
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const row = item as Record<string, unknown>;
        const tag = typeof row.tag === "string" ? displayTagText(row.tag.trim()) : "";
        return tag || null;
      })
      .filter((value): value is string => Boolean(value));
    if (tags.length > 0) return tags.join(", ");
  }
  const flat = result.tags.map((tag) => displayTagText(String(tag).trim())).filter(Boolean);
  return flat.length ? flat.join(", ") : "No tags";
}

function fieldValue(result: BakeoffResult | undefined, field: Field) {
  if (!result) return "Pending";
  if (result.status === "failed") return result.error_message || "Failed";
  if (result.status !== "succeeded") return result.status;
  if (field === "tags") return structuredTagSummary(result);
  if (field === "description") return result.ai_description || "No description";
  if (field === "characters") return result.character_names.length ? result.character_names.join(", ") : "No characters";
  return result.property_name || "No property";
}

function selectedReviewSlots(review: BakeoffReview | undefined): Slot[] {
  const fromScores = review?.scores?.winner_slots;
  if (Array.isArray(fromScores)) {
    return fromScores.filter((slot): slot is Slot => SLOTS.includes(slot as Slot));
  }
  return review?.winner_slot ? [review.winner_slot] : [];
}

function toggleSlot(slots: Slot[], slot: Slot) {
  return slots.includes(slot) ? slots.filter((item) => item !== slot) : [...slots, slot];
}

function RunStatusBadge({ status }: { status: string }) {
  const variant = status === "completed" ? "default" : status === "failed" ? "destructive" : "secondary";
  return <Badge variant={variant}>{status}</Badge>;
}

export default function AiTagBakeoffTab() {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();
  const op = usePersistentOperation("ai-tag-bakeoff");
  const [selectedRunId, setSelectedRunId] = useState("");
  const [name, setName] = useState("");
  const [sampleSize, setSampleSize] = useState(30);
  const [models, setModels] = useState<string[]>(["", "", "", "", ""]);

  const { data: openRouterConfig } = useQuery({
    queryKey: ["admin-config", "OPENROUTER_API_KEY", "AI_MODEL_POOL"],
    queryFn: () => call("get-config", { keys: ["OPENROUTER_API_KEY", "AI_MODEL_POOL"] }),
    staleTime: 30_000,
  });
  const openRouterKeyStatus = openRouterConfig?.config?.OPENROUTER_API_KEY as { configured?: unknown; updated_at?: unknown } | undefined;
  const openRouterKeyConfigured = openRouterKeyStatus?.configured === true;
  const openRouterAccountFingerprint = typeof openRouterKeyStatus?.updated_at === "string" ? openRouterKeyStatus.updated_at : "unset";
  const modelPool = normalizeAiModelPool(
    (openRouterConfig?.config?.AI_MODEL_POOL as Record<string, unknown> | undefined)?.value
      ?? openRouterConfig?.config?.AI_MODEL_POOL,
  );

  const bakeoffModelQueryKey = ["openrouter-vision-models-bakeoff", openRouterAccountFingerprint] as const;
  const {
    data: modelCatalog,
    isFetching: modelsFetching,
    isLoading: modelsLoading,
    error: modelsError,
    refetch: refetchModels,
  } = useQuery<{ models: VisionModel[]; warning: string | null }>({
    meta: { showsOwnError: true },
    queryKey: bakeoffModelQueryKey,
    enabled: !!openRouterConfig,
    queryFn: async () => {
      const data = await call("get-openrouter-vision-models");
      const warning = catalogWarningOf(data);
      const items = (data?.models ?? []) as Array<OpenRouterModelResponse & { supports_tools?: boolean; supports_structured_outputs?: boolean; supports_response_format?: boolean; tool_choice_modes?: string[]; input_modalities?: string[] }>;
      const incoming: VisionModel[] = items.map((m) => ({
        id: m.id,
        name: m.name ?? m.id,
        supports_tools: m.supports_tools,
        supports_structured_outputs: m.supports_structured_outputs,
        supports_response_format: m.supports_response_format,
        tool_choice_modes: m.tool_choice_modes,
        architecture: { input_modalities: m.input_modalities ?? m.architecture?.input_modalities },
        pricing: m.pricing,
      }));
      // A warning means the server fell back to a cached/partial catalog.
      // Keep it (merged with the last good one) and surface the warning.
      const previous = queryClient.getQueryData<{ models: VisionModel[] }>(bakeoffModelQueryKey)?.models;
      return { models: preserveCatalogOnWarning(previous, incoming, warning), warning };
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const modelData = modelCatalog?.models;
  const availableVisionModels = useMemo(() => (modelData ?? [])
    .filter((model) => supportsImageTaggingContract(model) && modelAllowedForTask(model.id, "vision_tagging", true)), [modelData]);
  const visionModels = useMemo(() => {
    const list = availableVisionModels.filter((model) => modelInPool(model.id, modelPool));
    const ordered = [...list].sort((a, b) => {
      if (a.supports_tools !== b.supports_tools) return a.supports_tools ? -1 : 1;
      if (a.supports_structured_outputs !== b.supports_structured_outputs) return a.supports_structured_outputs ? -1 : 1;
      if (a.supports_response_format !== b.supports_response_format) return a.supports_response_format ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    const byId = new Map(ordered.map((model) => [model.id, model]));
    for (const model of BAKEOFF_ONLY_MODELS) {
      if (modelInPool(model.id, modelPool)) byId.set(model.id, model);
    }
    // Ticked anthropic-direct/* models are not in the OpenRouter catalog; the
    // worker runs them through the direct Anthropic path.
    for (const id of modelPool["anthropic-direct"] ?? []) {
      if (id.startsWith("anthropic-direct/claude-")) byId.set(id, {
        id, name: id, supports_tools: true, tool_choice_modes: ["named"],
        architecture: { input_modalities: ["text", "image"] },
      });
    }
    return [...byId.values()];
  }, [availableVisionModels, modelPool]);
  const poolHidesAllBakeoffModels = !modelsLoading && visionModels.length === 0
    && availableVisionModels.length + BAKEOFF_ONLY_MODELS.length > 0;

  async function refreshModels() {
    const toastId = toast.loading("Refreshing OpenRouter vision models...");
    try {
      const result = await refetchModels();
      if (result.error) throw result.error;
      const count = (result.data?.models ?? []).filter((model) => supportsImageTaggingContract(model) && modelAllowedForTask(model.id, "vision_tagging", true)).length;
      toast.success(`OpenRouter vision models refreshed (${count})`, { id: toastId });
    } catch (e) {
      toast.error(`Failed to refresh models: ${(e as Error).message}`, { id: toastId });
    }
  }

  const { data: runsData, isLoading: runsLoading } = useQuery({
    queryKey: ["ai-tag-bakeoff-runs"],
    queryFn: () => call("list-ai-tag-bakeoff-runs"),
    refetchInterval: op.isActive || op.isQueued ? 3000 : 30_000,
  });
  const runs = (runsData?.runs ?? []) as BakeoffRun[];
  const activeRunId = selectedRunId || runs[0]?.id || "";

  const { data: runData, isLoading: runLoading } = useQuery({
    queryKey: ["ai-tag-bakeoff-run", activeRunId],
    enabled: !!activeRunId,
    queryFn: () => call("get-ai-tag-bakeoff-run", { run_id: activeRunId }),
    refetchInterval: op.isActive || op.isQueued ? 3000 : 15_000,
  });

  const currentRun = runData?.run as BakeoffRun | undefined;
  const assets = useMemo(() => (runData?.assets ?? []) as BakeoffAsset[], [runData?.assets]);
  const results = useMemo(() => (runData?.results ?? []) as BakeoffResult[], [runData?.results]);
  const reviews = useMemo(() => (runData?.reviews ?? []) as BakeoffReview[], [runData?.reviews]);

  const resultsByAsset = useMemo(() => {
    const map = new Map<string, Partial<Record<Slot, BakeoffResult>>>();
    for (const result of results) {
      const row = map.get(result.asset_id) ?? {};
      row[result.model_slot] = result;
      map.set(result.asset_id, row);
    }
    return map;
  }, [results]);

  const reviewsByAssetField = useMemo(() => {
    const map = new Map<string, BakeoffReview>();
    for (const review of reviews) map.set(`${review.asset_id}:${review.field}`, review);
    return map;
  }, [reviews]);

  const summary = useMemo(() => {
    const slots = runSlots(currentRun);
    const wins: Record<Slot, number> = { a: 0, b: 0, c: 0, d: 0, e: 0 };
    for (const review of reviews) {
      for (const slot of selectedReviewSlots(review)) wins[slot]++;
    }
    return {
      slots,
      totalResponses: (currentRun?.sample_size ?? 0) * slots.length,
      succeeded: results.filter((r) => r.status === "succeeded").length,
      failed: results.filter((r) => r.status === "failed").length,
      wins,
    };
  }, [currentRun, results, reviews]);
  const providerPatternSummary = useMemo(() => providerPatterns(results), [results]);

  // Re-queues an existing run; the worker only calls models whose answer for
  // an image has not succeeded yet.
  const retryFailed = useMutation({
    mutationFn: async (runId: string) => {
      await op.queue({
        params: { run_id: runId },
        initialProgress: { evaluated: 0, failed: 0, total: summary.totalResponses },
        forceRestart: true,
      });
    },
    onSuccess: () => toast.success("Retrying failed answers"),
    onError: (e: Error) => toast.error(e.message),
  });

  const createRun = useMutation({
    mutationFn: async () => {
      const selectedModels = models.map((m) => m.trim());
      if (selectedModels.some((m) => !m)) throw new Error("Choose five models");
      if (new Set(selectedModels).size !== 5) throw new Error("Choose five different models");
      const res = await call("create-ai-tag-bakeoff-run", {
        name: name.trim() || undefined,
        sample_size: sampleSize,
        model_ids: selectedModels,
      });
      await op.queue({
        params: { run_id: res.run.id },
        initialProgress: { evaluated: 0, failed: 0, total: sampleSize * 5 },
        forceRestart: true,
      });
      return res.run as BakeoffRun;
    },
    onSuccess: (run) => {
      toast.success("Bake-off queued");
      setSelectedRunId(run.id);
      queryClient.invalidateQueries({ queryKey: ["ai-tag-bakeoff-runs"] });
      queryClient.invalidateQueries({ queryKey: ["ai-tag-bakeoff-run", run.id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const scoreField = useMutation({
    mutationFn: (payload: { asset_id: string; field: Field | "overall"; winner_slots: Slot[] }) => call("score-ai-tag-bakeoff-field", {
      run_id: activeRunId,
      winner_slot: payload.winner_slots[0] ?? null,
      scores: { winner_slots: payload.winner_slots },
      ...payload,
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ai-tag-bakeoff-run", activeRunId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const opProgress = op.state.progress ?? {};
  const opTotal = (opProgress.total as number) || summary.totalResponses || 0;
  const opDone = ((opProgress.evaluated as number) || 0) + ((opProgress.failed as number) || 0);
  const progressPct = opTotal > 0 ? Math.min(100, Math.round((opDone / opTotal) * 100)) : 0;

  const modelSelect = (idx: number) => {
    const selectedId = models[idx];
    const selectedOutsidePool = !!selectedId && !modelInPool(selectedId, modelPool);
    const currentOption = selectedId
      ? availableVisionModels.find((model) => model.id === selectedId)
        ?? BAKEOFF_ONLY_MODELS.find((model) => model.id === selectedId)
        ?? { id: selectedId, name: selectedId }
      : undefined;
    const visibleModelsForSlot = includeCurrentModel(visionModels, currentOption);

    return (
      <div key={SLOTS[idx]} className="space-y-1">
        <Label className="text-xs">{SLOT_LABELS[SLOTS[idx]]}</Label>
        {visibleModelsForSlot.length > 0 ? (
          <Select value={models[idx]} onValueChange={(value) => setModels((prev) => {
            const next = [...prev];
            next[idx] = value;
            return next;
          })}>
            <SelectTrigger className="h-8 font-mono text-xs">
              <SelectValue placeholder={modelsLoading ? "Loading..." : "Select model"} />
            </SelectTrigger>
            <SelectContent className="sm:min-w-[28rem]">
              {visibleModelsForSlot.map((model) => (
                <SelectItem key={model.id} value={model.id} className="font-mono text-xs" suffix={formatOpenRouterPricing(model.pricing)}>
                  {fmtModel(model.id)}{selectedOutsidePool && model.id === selectedId ? " (turned off)" : ""}{model.supports_tools ? model.tool_choice_modes?.includes("named") ? " · tool named" : model.tool_choice_modes?.includes("required") ? " · tool required" : " · tool auto" : model.supports_structured_outputs ? " · schema" : " · json"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="text-[10px] text-amber-600">
            {poolHidesAllBakeoffModels
              ? "All bake-off models are turned off in Available models. Turn one on in Settings → Processing → AI Tagging."
              : "No bake-off models are available."}
          </p>
        )}
        {visibleModelsForSlot.length > 0 && (selectedOutsidePool || poolHidesAllBakeoffModels) && (
          <p className="text-[10px] text-amber-600">
            {selectedOutsidePool
              ? poolHidesAllBakeoffModels
                ? "This selected model is turned off in Available models and remains available. No other bake-off models are shown; turn one on in Settings → Processing → AI Tagging."
                : "This selected model is turned off in Available models and remains available until you replace it."
              : "No other bake-off models are shown. Add one in Settings → Processing → AI Tagging."}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <BarChart3 className="h-4 w-4" /> Vision Bake-Off
          </CardTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            title="Refresh model list from OpenRouter"
            disabled={!openRouterKeyConfigured || modelsFetching}
            onClick={refreshModels}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${modelsFetching ? "animate-spin" : ""}`} />
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {modelsFetching && (
            <div className="text-[10px] text-muted-foreground">
              {modelsLoading ? "Loading OpenRouter guardrail models..." : "Refreshing OpenRouter guardrail models..."}
            </div>
          )}
          {modelsError && (
            <div className="text-[10px] text-destructive">
              Failed to load OpenRouter models: {(modelsError as Error).message}
            </div>
          )}
          {modelCatalog?.warning && (
            <div className="text-[10px] text-amber-600">
              {modelCatalog.warning}; showing the last available catalog.
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {SLOTS.map((_, idx) => modelSelect(idx))}
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_120px_auto] items-end">
              <div className="space-y-1">
                <Label className="text-xs">Run name</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" placeholder="Vision bake-off" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Assets</Label>
                <Input type="number" min={1} max={500} value={sampleSize} onChange={(e) => setSampleSize(Number(e.target.value) || 1)} className="h-8 text-xs" />
              </div>
              <Button onClick={() => createRun.mutate()} disabled={createRun.isPending || op.isActive || op.isQueued} className="gap-1.5">
                {createRun.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                Start
              </Button>
            </div>
          </div>

          {(op.isActive || op.isQueued || op.state.status === "completed") && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">{op.isQueued ? "Queued" : op.isActive ? "Running" : op.state.result_message || "Latest run complete"}</span>
                <span className="font-mono">{opDone.toLocaleString()} / {opTotal.toLocaleString()}</span>
              </div>
              <Progress value={progressPct} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Trophy className="h-4 w-4" /> Results
            </CardTitle>
            <div className="flex items-center gap-2">
              <Select value={activeRunId} onValueChange={setSelectedRunId}>
                <SelectTrigger className="h-8 w-[320px] text-xs">
                  <SelectValue placeholder={runsLoading ? "Loading runs..." : "Select a run"} />
                </SelectTrigger>
                <SelectContent>
                  {runs.map((run) => (
                    <SelectItem key={run.id} value={run.id} className="text-xs">
                      {run.name} · {new Date(run.created_at).toLocaleDateString()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {currentRun && summary.failed > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  disabled={retryFailed.isPending || op.isActive || op.isQueued}
                  onClick={() => retryFailed.mutate(currentRun.id)}
                >
                  {retryFailed.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                  Retry {summary.failed} failed
                </Button>
              )}
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => {
                queryClient.invalidateQueries({ queryKey: ["ai-tag-bakeoff-runs"] });
                if (activeRunId) queryClient.invalidateQueries({ queryKey: ["ai-tag-bakeoff-run", activeRunId] });
              }}>
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!activeRunId && <div className="text-sm text-muted-foreground">No bake-off runs yet.</div>}
          {runLoading && <div className="text-sm text-muted-foreground">Loading run...</div>}
          {currentRun && (
            <>
              <div className="grid gap-2 md:grid-cols-4 xl:grid-cols-7">
                <div className="rounded-md border border-border p-3">
                  <div className="text-xs text-muted-foreground">Status</div>
                  <RunStatusBadge status={currentRun.status} />
                </div>
                <div className="rounded-md border border-border p-3">
                  <div className="text-xs text-muted-foreground">Responses</div>
                  <div className="text-sm font-medium">{summary.succeeded} / {summary.totalResponses}</div>
                </div>
                {summary.slots.map((slot) => (
                  <div key={slot} className="rounded-md border border-border p-3">
                    <div className="text-xs text-muted-foreground">{SLOT_LABELS[slot]} wins</div>
                    <div className="text-sm font-medium">{summary.wins[slot]}</div>
                  </div>
                ))}
              </div>

              {providerPatternSummary.length > 0 && (
                <div className="rounded-md border border-border p-3">
                  <div className="mb-2 text-xs font-medium text-muted-foreground">Provider Patterns</div>
                  <div className="flex flex-wrap gap-2">
                    {providerPatternSummary.slice(0, 12).map((entry) => (
                      <Badge
                        key={`${entry.model}:${entry.provider}`}
                        variant={entry.failed > 0 ? "destructive" : "secondary"}
                        className="max-w-full justify-start font-mono text-[10px]"
                        title={`${entry.model} via ${entry.provider}`}
                      >
                        <span className="truncate">{fmtModel(entry.model)} / {entry.provider}</span>
                        <span className="ml-1 shrink-0">{entry.succeeded} ok · {entry.failed} fail</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-4">
                {assets.map((asset) => {
                  const bySlot = resultsByAsset.get(asset.id) ?? {};
                  const overallReview = reviewsByAssetField.get(`${asset.id}:overall`);
                  const overallSlots = selectedReviewSlots(overallReview);
                  return (
                    <div key={asset.id} className="rounded-md border border-border overflow-hidden">
                      <div className="grid gap-3 lg:grid-cols-[220px_1fr] p-3 bg-muted/30">
                        <div className="flex gap-3 min-w-0">
                          {asset.thumbnail_url ? (
                            <HoverCard openDelay={150} closeDelay={80}>
                              <HoverCardTrigger asChild>
                                <img src={asset.thumbnail_url} alt="" className="h-24 w-24 shrink-0 object-contain rounded border border-border bg-background" />
                              </HoverCardTrigger>
                              <HoverCardContent side="right" align="start" className="w-[min(640px,80vw)] p-2">
                                <img src={asset.thumbnail_url} alt={asset.filename ?? ""} className="max-h-[70vh] w-full object-contain rounded bg-background" />
                              </HoverCardContent>
                            </HoverCard>
                          ) : (
                            <div className="h-24 w-24 rounded border border-border bg-muted" />
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-medium truncate" title={asset.filename ?? ""}>{asset.filename}</div>
                            <div className="text-xs text-muted-foreground line-clamp-3" title={asset.relative_path ?? ""}>{asset.relative_path}</div>
                            <div className="flex gap-1 pt-2">
                              {summary.slots.map((slot) => (
                                <Button
                                  key={slot}
                                  variant={overallSlots.includes(slot) ? "default" : "outline"}
                                  size="sm"
                                  className="h-7 px-2 text-xs"
                                  onClick={() => scoreField.mutate({ asset_id: asset.id, field: "overall", winner_slots: toggleSlot(overallSlots, slot) })}
                                >
                                  {overallSlots.includes(slot) && <Check className="mr-1 h-3 w-3" />}
                                  {slot.toUpperCase()}
                                </Button>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-5">
                          {summary.slots.map((slot) => (
                            <div key={slot} className="rounded border border-border bg-background p-2 min-w-0">
                              <div className="font-medium truncate" title={runModelId(currentRun, slot)}>{SLOT_LABELS[slot]}</div>
                              <div className="font-mono text-muted-foreground truncate" title={runModelId(currentRun, slot)}>{fmtModel(runModelId(currentRun, slot))}</div>
                              <div className="pt-1">
                                <Badge variant={bySlot[slot]?.status === "succeeded" ? "default" : bySlot[slot]?.status === "failed" ? "destructive" : "secondary"}>
                                  {bySlot[slot]?.status ?? "pending"}
                                </Badge>
                              </div>
                              <div className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                                <span>Time</span><span className="text-right tabular-nums">{formatLatency(bySlot[slot]?.latency_ms)}</span>
                                <span>In</span><span className="text-right tabular-nums">{formatTokens(bySlot[slot]?.prompt_tokens)}</span>
                                <span>Out</span><span className="text-right tabular-nums">{formatTokens(bySlot[slot]?.completion_tokens)}</span>
                                <span>Cost</span><span className="text-right tabular-nums">{formatCost(bySlot[slot]?.cost_usd)}</span>
                                <span>Endpoint</span><span className="truncate text-right font-mono" title={resultEndpointTitle(bySlot[slot])}>{resultProvider(bySlot[slot])}</span>
                                <span>Mode</span><span className="truncate text-right" title={outputModeLabel(bySlot[slot])}>{outputModeLabel(bySlot[slot])}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="overflow-hidden">
                        <table className="w-full table-fixed text-sm">
                          <thead>
                            <tr className="border-t border-border bg-muted/20">
                              <th className="w-28 px-3 py-2 text-left text-xs font-medium text-muted-foreground">Field</th>
                              {summary.slots.map((slot) => (
                                <th key={slot} className="px-3 py-2 text-left text-xs font-medium text-muted-foreground">{SLOT_LABELS[slot]}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {(["tags", "description", "characters", "property"] as Field[]).map((field) => {
                              const review = reviewsByAssetField.get(`${asset.id}:${field}`);
                              const selectedSlots = selectedReviewSlots(review);
                              return (
                                <tr key={field} className="border-t border-border align-top">
                                  <td className="px-3 py-3 text-xs font-medium text-muted-foreground">{FIELD_LABELS[field]}</td>
                                  {summary.slots.map((slot) => {
                                    const selected = selectedSlots.includes(slot);
                                    const result = bySlot[slot];
                                    return (
                                      <td key={slot} className="min-w-0 px-3 py-3">
                                        <button
                                          className={`w-full overflow-hidden rounded-md border p-2 text-left transition-colors ${selected ? "border-primary bg-primary/10" : "border-border hover:bg-muted/50"}`}
                                          onClick={() => scoreField.mutate({ asset_id: asset.id, field, winner_slots: toggleSlot(selectedSlots, slot) })}
                                        >
                                          <div className="min-h-10 text-xs leading-relaxed whitespace-pre-wrap break-words">
                                            {fieldValue(result, field)}
                                          </div>
                                          <div className="mt-2 text-[10px] text-muted-foreground">{selected ? "Selected winner" : "Click to select"}</div>
                                        </button>
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
