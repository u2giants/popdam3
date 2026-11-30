import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAdminApi } from "@/hooks/useAdminApi";
import {
  CAPABILITY_CHIP_LABELS,
  modelCapabilityChips,
  modelEndpointOf,
  modelPricingLabel,
  modelStructuredOutputSummary,
  type AiCapabilityChip,
} from "@/lib/ai-model-catalog";
import { saveAiModelPool, saveAiProviderKey, type AiModelKeyField } from "@/lib/ai-model-config-save";
import {
  AI_MODEL_ENDPOINTS,
  modelInPool,
  normalizeAiModelPool,
  sameAiModelPool,
  type AiModelEndpoint,
  type AiModelPool,
} from "@/lib/ai-model-options";
import {
  AI_PROVIDERS,
  assignedConnectedModels,
  findDroppedInUseFeatures,
  type AiProviderDefinition,
} from "./ai-features-registry";
import type { CatalogVisionModel } from "./useAiSettingsData";

type CapabilityFilter = "all" | AiCapabilityChip;

function endpointUsesAllModels(pool: AiModelPool, endpoint: AiModelEndpoint): boolean {
  return !Array.isArray(pool[endpoint]);
}

function providerModelsFor(provider: AiProviderDefinition, catalogModels: CatalogVisionModel[]): CatalogVisionModel[] {
  if (!provider.endpoint) return [];
  return catalogModels.filter((m) => modelEndpointOf(m.id) === provider.endpoint);
}

/**
 * Step 1 — Model Pool: manage provider API keys and tick which models each
 * provider may supply to AI Features.
 */
export function AiModelPoolTab({
  configLoaded,
  configuredKeys,
  savedModelPool,
  savedTaskModels,
  savedDisplayNames,
  savedPdfVisionModel,
  catalogModels,
  catalogWarning,
  providerErrors,
  loadingModels,
  fetchingModels,
  modelsError,
  onRefreshCatalog,
}: {
  configLoaded: boolean;
  configuredKeys: Record<AiModelKeyField, boolean>;
  savedModelPool: AiModelPool;
  savedTaskModels: Record<string, string>;
  savedDisplayNames: Record<string, string>;
  savedPdfVisionModel: string;
  catalogModels: CatalogVisionModel[];
  catalogWarning: string | null;
  providerErrors: Record<string, string>;
  loadingModels: boolean;
  fetchingModels: boolean;
  modelsError: unknown;
  onRefreshCatalog: () => Promise<void>;
}) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const [draftPool, setDraftPool] = useState<AiModelPool | null>(null);
  const [search, setSearch] = useState("");
  const [showTickedOnly, setShowTickedOnly] = useState(false);
  const [capabilityFilter, setCapabilityFilter] = useState<CapabilityFilter>("all");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [replacing, setReplacing] = useState<Record<string, boolean>>({});
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [keyVisible, setKeyVisible] = useState<Record<string, boolean>>({});
  const [savingKeyProvider, setSavingKeyProvider] = useState<string | null>(null);
  const [poolError, setPoolError] = useState<string | null>(null);

  const activePool = useMemo(
    () => normalizeAiModelPool(draftPool ?? savedModelPool),
    [draftPool, savedModelPool],
  );
  const isDirty = configLoaded && draftPool !== null && !sameAiModelPool(activePool, savedModelPool);
  const anyCustomList = AI_MODEL_ENDPOINTS.some((ep) => Array.isArray(activePool[ep]));
  const anyAllMode = AI_MODEL_ENDPOINTS.some((ep) => endpointUsesAllModels(activePool, ep));
  const query = search.trim().toLowerCase();
  const hasActiveFilter = query.length > 0 || showTickedOnly || capabilityFilter !== "all";

  const usageMap = useMemo(
    () => assignedConnectedModels(savedTaskModels, savedPdfVisionModel),
    [savedTaskModels, savedPdfVisionModel],
  );

  const totalTickedCount = useMemo(
    () => catalogModels.filter((m) => modelInPool(m.id, activePool)).length,
    [catalogModels, activePool],
  );

  function updatePool(next: AiModelPool) {
    setPoolError(null);
    setDraftPool(normalizeAiModelPool(next));
  }

  function setModelTicked(modelId: string, ticked: boolean) {
    const endpoint = modelEndpointOf(modelId);
    const endpointIds = catalogModels
      .filter((m) => modelEndpointOf(m.id) === endpoint)
      .map((m) => m.id);
    const base = endpointUsesAllModels(activePool, endpoint)
      ? endpointIds
      : (activePool[endpoint] ?? []).filter((id) => endpointIds.includes(id) || id === modelId);
    const nextIds = ticked
      ? [...new Set([...base, modelId])]
      : base.filter((id) => id !== modelId);
    updatePool({ ...activePool, [endpoint]: [...new Set(nextIds)].sort() });
  }

  function setProviderShownTicked(endpoint: AiModelEndpoint, visible: CatalogVisionModel[], ticked: boolean) {
    const endpointIds = catalogModels
      .filter((m) => modelEndpointOf(m.id) === endpoint)
      .map((m) => m.id);
    const base = endpointUsesAllModels(activePool, endpoint)
      ? endpointIds
      : (activePool[endpoint] ?? []).filter((id) => endpointIds.includes(id));
    const targetIds = new Set(visible.map((m) => m.id));
    const nextIds = ticked
      ? [...new Set([...base, ...targetIds])]
      : base.filter((id) => !targetIds.has(id));
    updatePool({ ...activePool, [endpoint]: [...new Set(nextIds)].sort() });
  }

  function resetToAllModels() {
    const next: AiModelPool = { ...activePool };
    for (const ep of AI_MODEL_ENDPOINTS) delete next[ep];
    updatePool(next);
  }

  const savePoolMutation = useMutation({
    mutationFn: (pool: AiModelPool) => saveAiModelPool(call, pool),
    onSuccess: () => {
      setPoolError(null);
      setDraftPool(null);
      toast.success("Model Pool saved");
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e: Error) => {
      setPoolError(e.message);
      toast.error(e.message);
    },
  });

  function handleSavePool() {
    const dropped = findDroppedInUseFeatures(
      savedModelPool,
      activePool,
      catalogModels.map((m) => m.id),
      savedTaskModels,
      savedPdfVisionModel,
    );
    if (dropped.length > 0) {
      const featureNames = [...new Set(dropped.flatMap((d) => d.featureLabels))];
      const message = `Still used by ${featureNames.join(", ")}. Choose other models for them in Step 2 — AI Features first.`;
      setPoolError(message);
      toast.error(message);
      return;
    }
    savePoolMutation.mutate(activePool);
  }

  async function handleSaveKey(provider: AiProviderDefinition, e: FormEvent) {
    e.preventDefault();
    const value = keyInputs[provider.id] ?? "";
    setSavingKeyProvider(provider.id);
    try {
      await saveAiProviderKey(call, {
        field: provider.keyField,
        value,
        savedTaskModels,
      });
      setKeyInputs((prev) => ({ ...prev, [provider.id]: "" }));
      setReplacing((prev) => ({ ...prev, [provider.id]: false }));
      await queryClient.refetchQueries({ queryKey: ["admin-config"] });
      toast.success(`${provider.label} API key saved`);
      if (provider.canRefresh) {
        await onRefreshCatalog();
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingKeyProvider(null);
    }
  }

  async function handleClearKey(provider: AiProviderDefinition) {
    setSavingKeyProvider(provider.id);
    try {
      await saveAiProviderKey(call, {
        field: provider.keyField,
        value: "",
        clear: true,
        savedTaskModels,
      });
      setKeyInputs((prev) => ({ ...prev, [provider.id]: "" }));
      setReplacing((prev) => ({ ...prev, [provider.id]: false }));
      await queryClient.refetchQueries({ queryKey: ["admin-config"] });
      toast.success(`${provider.label} API key removed`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingKeyProvider(null);
    }
  }

  function filterProviderModels(models: CatalogVisionModel[]): CatalogVisionModel[] {
    return models.filter((model) => {
      if (showTickedOnly && !modelInPool(model.id, activePool)) return false;
      if (capabilityFilter !== "all" && !modelCapabilityChips(model).includes(capabilityFilter)) return false;
      if (query) {
        const displayName = savedDisplayNames[model.id] || model.name || "";
        if (!`${displayName} ${model.id}`.toLowerCase().includes(query)) return false;
      }
      return true;
    });
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Step 1 — Model Pool</h3>
        <p className="mt-1 max-w-3xl text-xs text-muted-foreground leading-relaxed">
          The only AI models PopDAM may use. Download each provider&apos;s latest list, then tick the models it may supply.
          Next, in <strong className="text-foreground">Step 2 — AI Features</strong>, choose which ticked models each part of the app uses.
          A model that a feature uses cannot be unticked until that feature is moved to another model.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          className="h-8 gap-1.5 text-xs"
          onClick={() => void onRefreshCatalog()}
          disabled={!configLoaded || fetchingModels}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${fetchingModels ? "animate-spin" : ""}`} />
          {fetchingModels ? "Downloading…" : "Download latest from all providers"}
        </Button>

        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter models, e.g. gpt or flash"
          aria-label="Filter models"
          className="h-8 w-64 text-xs"
        />

        <label className="flex cursor-pointer items-center gap-2 text-xs">
          <Checkbox
            checked={showTickedOnly}
            onCheckedChange={(checked) => setShowTickedOnly(checked === true)}
            aria-label="Ticked only"
          />
          <span>Ticked only</span>
        </label>

        <select
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          value={capabilityFilter}
          onChange={(e) => setCapabilityFilter(e.target.value as CapabilityFilter)}
          aria-label="Filter by capability"
        >
          <option value="all">All capabilities</option>
          {(Object.keys(CAPABILITY_CHIP_LABELS) as AiCapabilityChip[]).map((chip) => (
            <option key={chip} value={chip}>{CAPABILITY_CHIP_LABELS[chip]}</option>
          ))}
        </select>
      </div>

      {modelsError && (
        <p className="text-xs text-destructive">
          Could not load model catalog: {(modelsError as Error).message}
        </p>
      )}
      {loadingModels && (
        <p className="text-xs text-muted-foreground">Loading provider model lists…</p>
      )}

      <div className="space-y-3">
        {AI_PROVIDERS.map((provider) => {
          const isConfigured = configuredKeys[provider.keyField];
          const providerModels = providerModelsFor(provider, catalogModels);
          const visibleModels = filterProviderModels(providerModels);
          const tickedCount = providerModels.filter((m) => modelInPool(m.id, activePool)).length;
          const allMode = provider.endpoint ? endpointUsesAllModels(activePool, provider.endpoint) : false;
          const isExpanded = !!provider.endpoint && providerModels.length > 0 && (!!expanded[provider.id] || hasActiveFilter);
          const showKeyForm = !isConfigured || !!replacing[provider.id];
          const keyVal = keyInputs[provider.id] ?? "";
          const visible = !!keyVisible[provider.id];
          const isSavingThisKey = savingKeyProvider === provider.id;
          const providerError = (provider.endpoint ? providerErrors[provider.endpoint] : undefined)
            ?? (provider.id === "openrouter" ? catalogWarning : null);

          return (
            <Card
              key={provider.id}
              className={!isConfigured ? "bg-muted/20" : undefined}
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold">{provider.label}</h4>
                    <p className="text-xs text-muted-foreground">
                      {isConfigured ? "Key saved" : "No API key set"}
                      {providerError ? (
                        <span className="text-destructive"> · {providerError}</span>
                      ) : isConfigured && provider.endpoint && providerModels.length === 0 && !loadingModels && !fetchingModels ? (
                        <span> · Click Download latest to load models from this provider.</span>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {provider.endpoint && (
                      <Badge variant="secondary" className="text-xs font-normal">
                        {tickedCount} ticked of {providerModels.length} available
                        {allMode ? " · all + future" : ""}
                      </Badge>
                    )}

                    {provider.canRefresh && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        disabled={!isConfigured || fetchingModels}
                        onClick={() => void onRefreshCatalog()}
                      >
                        {fetchingModels ? "Downloading…" : "Download latest"}
                      </Button>
                    )}

                    {isConfigured && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setReplacing((prev) => ({ ...prev, [provider.id]: !prev[provider.id] }))}
                      >
                        {replacing[provider.id] ? "Cancel" : "Replace key"}
                      </Button>
                    )}

                    {provider.endpoint && providerModels.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setExpanded((prev) => ({ ...prev, [provider.id]: !prev[provider.id] }))}
                      >
                        {isExpanded ? "Hide models" : "Show models"}
                      </Button>
                    )}
                  </div>
                </div>

                {showKeyForm && (
                  <form className="space-y-1.5 border-t border-border/60 pt-3" onSubmit={(e) => void handleSaveKey(provider, e)}>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[240px] max-w-md">
                        <Input
                          type={visible ? "text" : "password"}
                          autoComplete="off"
                          aria-label={`${provider.label} API Key`}
                          value={keyVal}
                          onChange={(e) => setKeyInputs((prev) => ({ ...prev, [provider.id]: e.target.value }))}
                          placeholder={isConfigured ? `Enter a replacement ${provider.label} API key` : `Paste the ${provider.label} API key (${provider.placeholder})`}
                          className="h-8 pr-14 font-mono text-xs"
                        />
                        {provider.id === "openrouter" && keyVal.length > 0 && (
                          <span className="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums">
                            {keyVal.length}c
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label={visible ? `Hide ${provider.label} API Key` : `Show ${provider.label} API Key`}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          onClick={() => setKeyVisible((prev) => ({ ...prev, [provider.id]: !prev[provider.id] }))}
                        >
                          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>

                      <Button
                        type="submit"
                        size="sm"
                        className="h-8 gap-1 text-xs"
                        disabled={!keyVal.trim() || isSavingThisKey}
                      >
                        <KeyRound className="h-3 w-3" />
                        {isSavingThisKey ? "Saving…" : "Save key"}
                      </Button>

                      {isConfigured && replacing[provider.id] && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 text-xs text-destructive hover:text-destructive"
                          disabled={isSavingThisKey}
                          onClick={() => void handleClearKey(provider)}
                        >
                          Remove saved key
                        </Button>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">{provider.hint}</p>
                  </form>
                )}

                {isExpanded && provider.endpoint && (
                  <div className="space-y-2 border-t border-border/60 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        {visibleModels.length} shown of {providerModels.length}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          disabled={visibleModels.length === 0 || savePoolMutation.isPending}
                          onClick={() => setProviderShownTicked(provider.endpoint!, visibleModels, true)}
                        >
                          Tick shown
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          disabled={visibleModels.length === 0 || savePoolMutation.isPending}
                          onClick={() => setProviderShownTicked(provider.endpoint!, visibleModels, false)}
                        >
                          Untick shown
                        </Button>
                      </div>
                    </div>

                    {visibleModels.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No models match.</p>
                    ) : (
                      <ul className="grid max-h-[420px] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                        {visibleModels.map((model) => {
                          const ticked = modelInPool(model.id, activePool);
                          const displayName = savedDisplayNames[model.id] || model.name;
                          const usedBy = usageMap.get(model.id);
                          const chips = modelCapabilityChips(model);
                          const structured = modelStructuredOutputSummary(model);
                          const pricing = modelPricingLabel(model);

                          return (
                            <li
                              key={model.id}
                              className="rounded border border-border/60 bg-background/60 p-2 hover:bg-muted/30"
                            >
                              <label className="flex cursor-pointer items-start gap-2.5">
                                <Checkbox
                                  checked={ticked}
                                  onCheckedChange={(checked) => setModelTicked(model.id, checked === true)}
                                  disabled={savePoolMutation.isPending}
                                  aria-label={`${ticked ? "Untick" : "Tick"} ${model.id}`}
                                  className="mt-0.5"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-xs font-medium break-all">{model.id}</span>
                                    {usedBy && usedBy.length > 0 && (
                                      <Badge
                                        variant="secondary"
                                        className="text-[10px]"
                                        title={`Used by: ${usedBy.join(", ")}`}
                                      >
                                        In use
                                      </Badge>
                                    )}
                                  </div>
                                  {displayName && displayName !== model.id && (
                                    <p className="text-[11px] text-muted-foreground break-words">{displayName}</p>
                                  )}
                                  <div className="flex flex-wrap items-center gap-1">
                                    {chips.map((chip) => (
                                      <Badge key={chip} variant="outline" className="px-1.5 py-0 text-[9px]">
                                        {CAPABILITY_CHIP_LABELS[chip]}
                                      </Badge>
                                    ))}
                                    {structured && (
                                      <span className="text-[10px] text-muted-foreground">· {structured}</span>
                                    )}
                                    <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                                      · {pricing}
                                    </span>
                                  </div>
                                </div>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {poolError && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive" role="alert">
          {poolError}
        </p>
      )}

      <div
        className={`sticky bottom-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-2.5 shadow-sm ${
          isDirty
            ? "border-amber-500/60 bg-amber-950/30 dark:bg-amber-950/50"
            : "border-border bg-card/95 backdrop-blur"
        }`}
      >
        <span className="text-xs text-muted-foreground" aria-live="polite">
          <strong className="text-foreground">{totalTickedCount}</strong> model(s) ticked
          {anyAllMode ? " (all + future)" : ""}
          {isDirty ? " — not saved yet" : ""}
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs"
            disabled={!anyCustomList || savePoolMutation.isPending}
            onClick={resetToAllModels}
          >
            Reset to all models
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            disabled={!isDirty || savePoolMutation.isPending}
            onClick={() => {
              setPoolError(null);
              setDraftPool(null);
            }}
          >
            Undo changes
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 text-xs"
            disabled={!isDirty || savePoolMutation.isPending}
            onClick={handleSavePool}
          >
            {savePoolMutation.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}
