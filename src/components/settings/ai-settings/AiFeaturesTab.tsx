import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAdminApi } from "@/hooks/useAdminApi";
import {
  modelCapabilityChips,
  modelMeetsTaskRequirements,
  modelPricingLabel,
  modelStructuredOutputSummary,
  taskRequirementChips,
} from "@/lib/ai-model-catalog";
import {
  saveAiTaskModels,
  savePdfSampleVisionModel,
  type AiModelKeyField,
} from "@/lib/ai-model-config-save";
import {
  includeCurrentModel,
  modelAllowedForTask,
  modelInPool,
  modelSelectorPresentation,
  type AiModelPool,
} from "@/lib/ai-model-options";
import {
  POPDAM_AI_FEATURES,
  TASK_MODEL_BRIEFS,
  type AiFeatureArea,
  type PopdamAiFeature,
} from "./ai-features-registry";
import type { CatalogVisionModel } from "./useAiSettingsData";

const EMPTY_VALUE = "__none__";

interface FeatureDraft {
  primary: string;
  fallback: string;
  providerPin: string;
}

function savedDraftFor(
  feature: PopdamAiFeature,
  savedTaskModels: Record<string, string>,
  savedPdfVisionModel: string,
): FeatureDraft {
  if (feature.storage === "pdf_extraction_config") {
    return { primary: savedPdfVisionModel || "", fallback: "", providerPin: "" };
  }
  if (feature.storage === "task_models" && feature.taskKey) {
    return {
      primary: savedTaskModels[feature.taskKey] || "",
      fallback: feature.fallbackKey ? savedTaskModels[feature.fallbackKey] || "" : "",
      providerPin: feature.providerPinKey ? savedTaskModels[feature.providerPinKey] || "" : "",
    };
  }
  return { primary: "", fallback: "", providerPin: "" };
}

function sameDraft(a: FeatureDraft, b: FeatureDraft): boolean {
  return a.primary === b.primary && a.fallback === b.fallback && a.providerPin === b.providerPin;
}

async function copyTaskBrief(featureId: string, label: string) {
  const brief = TASK_MODEL_BRIEFS[featureId];
  if (!brief) return;
  try {
    await navigator.clipboard.writeText(brief);
    toast.success(`Copied "${label}" model-selection brief to clipboard`);
  } catch {
    toast.error("Failed to copy to clipboard");
  }
}

/**
 * Step 2 — AI Features: every place PopDAM uses AI, grouped by area, picking
 * only models ticked in Step 1 — Model Pool.
 */
export function AiFeaturesTab({
  configLoaded,
  configuredKeys,
  savedModelPool,
  savedTaskModels,
  savedDisplayNames,
  savedPdfVisionModel,
  catalogModels,
  loadingModels,
  onNavigate,
}: {
  configLoaded: boolean;
  configuredKeys: Record<AiModelKeyField, boolean>;
  savedModelPool: AiModelPool;
  savedTaskModels: Record<string, string>;
  savedDisplayNames: Record<string, string>;
  savedPdfVisionModel: string;
  catalogModels: CatalogVisionModel[];
  loadingModels: boolean;
  onNavigate?: (tab: string, subTab?: string) => void;
}) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const [drafts, setDrafts] = useState<Record<string, FeatureDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const areas = useMemo(() => {
    const grouped: Array<{ area: AiFeatureArea; features: PopdamAiFeature[] }> = [];
    for (const feature of POPDAM_AI_FEATURES) {
      let group = grouped.find((g) => g.area === feature.area);
      if (!group) {
        group = { area: feature.area, features: [] };
        grouped.push(group);
      }
      group.features.push(feature);
    }
    return grouped;
  }, []);

  function getSaved(feature: PopdamAiFeature): FeatureDraft {
    return savedDraftFor(feature, savedTaskModels, savedPdfVisionModel);
  }

  function getDraft(feature: PopdamAiFeature): FeatureDraft {
    return drafts[feature.id] ?? getSaved(feature);
  }

  function patchDraft(feature: PopdamAiFeature, patch: Partial<FeatureDraft>) {
    const current = getDraft(feature);
    setDrafts((prev) => ({
      ...prev,
      [feature.id]: { ...current, ...patch },
    }));
  }

  function undoFeature(feature: PopdamAiFeature) {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[feature.id];
      return next;
    });
  }

  async function saveFeature(feature: PopdamAiFeature) {
    const draft = getDraft(feature);
    setSavingId(feature.id);
    try {
      if (feature.storage === "pdf_extraction_config") {
        await savePdfSampleVisionModel(call, draft.primary);
      } else if (feature.storage === "task_models" && feature.taskKey) {
        const nextTaskModels: Record<string, string> = {
          ...savedTaskModels,
          [feature.taskKey]: draft.primary,
        };
        if (feature.fallbackKey) nextTaskModels[feature.fallbackKey] = draft.fallback;
        if (feature.providerPinKey) nextTaskModels[feature.providerPinKey] = draft.providerPin;
        await saveAiTaskModels(call, {
          nextTaskModels,
          savedTaskModels,
          configuredKeys,
        });
      }
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[feature.id];
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["admin-config"] });
      toast.success(`Saved ${feature.label}.`);
    } catch (e) {
      toast.error(`Could not save ${feature.label}: ${(e as Error).message}`);
    } finally {
      setSavingId(null);
    }
  }

  function modeBadgeLabel(feature: PopdamAiFeature): string {
    switch (feature.mode) {
      case "primary_fallback":
        return "Primary + Fallback";
      case "single":
        return "One model";
      case "pool_direct":
        return "Uses Model Pool directly";
      case "self_hosted":
        return "Self-hosted";
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Step 2 — AI Features</h3>
        <p className="mt-1 max-w-3xl text-xs text-muted-foreground leading-relaxed">
          Every place PopDAM uses AI. Pick which models each one uses — only models ticked in{" "}
          <strong className="text-foreground">Step 1 — Model Pool</strong> can be chosen. A feature with nothing chosen stops and says so.
        </p>
      </div>

      {!configLoaded && (
        <p className="text-xs text-muted-foreground">Loading AI feature assignments…</p>
      )}

      {areas.map((group) => (
        <div key={group.area} className="space-y-2.5">
          <h4 className="pt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {group.area}
          </h4>

          {group.features.map((feature) => {
            const draft = getDraft(feature);
            const saved = getSaved(feature);
            const isSelectable = feature.storage === "task_models" || feature.storage === "pdf_extraction_config";
            const dirty = configLoaded && isSelectable && !sameDraft(draft, saved);

            const taskValidationKey = feature.storage === "pdf_extraction_config"
              ? "pdf_extraction"
              : (feature.taskKey ?? feature.id);
            const requirements = {
              requiresVision: feature.requiresVision,
              requiresTools: feature.requiresTools,
              requiresStructuredOutput: feature.requiresStructuredOutput,
            };
            const reqChips = taskRequirementChips(requirements);
            const requirementLabel = feature.requiresStructuredOutput
              ? "image input plus tool calls, structured outputs, or JSON mode"
              : feature.requiresTools
                ? "tool use"
                : feature.requiresVision
                  ? "image input"
                  : "";
            const meetsReqs = (m: CatalogVisionModel | undefined) => {
              if (!m) return false;
              return modelMeetsTaskRequirements(m, requirements);
            };

            const taskCandidates = catalogModels.filter((m) => modelAllowedForTask(m.id, taskValidationKey));
            const taskCandidatesBeforePool = (feature.requiresVision || feature.requiresTools || feature.requiresStructuredOutput)
              ? taskCandidates.filter(meetsReqs)
              : taskCandidates;
            const filteredList = taskCandidatesBeforePool.filter((m) => modelInPool(m.id, savedModelPool));
            const poolHidAll = taskCandidatesBeforePool.length > 0 && filteredList.length === 0;

            const currentVal = draft.primary;
            const currentAllowed = !currentVal || modelAllowedForTask(currentVal, taskValidationKey);
            const currentCatalogMatch = catalogModels.find((m) => m.id === currentVal);
            const currentMeetsReqs = currentAllowed
              && (!currentVal || (!(feature.requiresVision || feature.requiresTools || feature.requiresStructuredOutput) || meetsReqs(currentCatalogMatch)));
            const primaryOptions = currentVal && !filteredList.some((m) => m.id === currentVal)
              ? includeCurrentModel(
                filteredList,
                currentCatalogMatch ?? {
                  id: currentVal,
                  name: currentVal,
                  supportsTools: false,
                  supportsStructuredOutputs: false,
                  supportsResponseFormat: false,
                  toolChoiceModes: [],
                  inputModalities: [],
                  pricing: null,
                },
              )
              : filteredList;

            const fallbackVal = draft.fallback;
            const fallbackCandidatesBeforePool = taskCandidatesBeforePool.filter((m) =>
              modelAllowedForTask(m.id, taskValidationKey, true),
            );
            const fallbackFiltered = fallbackCandidatesBeforePool.filter((m) => modelInPool(m.id, savedModelPool));
            const poolHidAllFallback = fallbackCandidatesBeforePool.length > 0 && fallbackFiltered.length === 0;
            const fallbackCatalogMatch = catalogModels.find((m) => m.id === fallbackVal);
            const fallbackOptions = feature.fallbackKey
              ? (fallbackVal && !fallbackFiltered.some((m) => m.id === fallbackVal)
                ? includeCurrentModel(
                  fallbackFiltered,
                  fallbackCatalogMatch ?? {
                    id: fallbackVal,
                    name: fallbackVal,
                    supportsTools: false,
                    supportsStructuredOutputs: false,
                    supportsResponseFormat: false,
                    toolChoiceModes: [],
                    inputModalities: [],
                    pricing: null,
                  },
                )
                : fallbackFiltered)
              : [];

            const unavailableModels: string[] = [];
            if (isSelectable && saved.primary && !modelInPool(saved.primary, savedModelPool)) {
              unavailableModels.push(saved.primary);
            }
            if (isSelectable && saved.fallback && !modelInPool(saved.fallback, savedModelPool)) {
              unavailableModels.push(saved.fallback);
            }

            const borderClass = dirty
              ? "border-l-4 border-l-primary"
              : !feature.connected
                ? "border-l-4 border-l-muted-foreground/40"
                : isSelectable && !currentVal
                  ? "border-l-4 border-l-destructive"
                  : "border-l-4 border-l-emerald-500";

            const renderSelect = (
              ariaLabel: string,
              value: string,
              options: CatalogVisionModel[],
              placeholder: string,
              allowClear: boolean,
              poolHidesAll: boolean,
              hasEligible: boolean,
              isFallback: boolean,
              onValueChange: (val: string) => void,
            ) => {
              const mode = modelSelectorPresentation(options.length, hasEligible, poolHidesAll);
              if (mode === "select") {
                return (
                  <Select
                    value={value || (allowClear ? EMPTY_VALUE : "")}
                    onValueChange={(val) => onValueChange(val === EMPTY_VALUE ? "" : val)}
                  >
                    <SelectTrigger className="h-8 text-xs font-mono max-w-xl" aria-label={ariaLabel}>
                      <SelectValue placeholder={placeholder} />
                    </SelectTrigger>
                    <SelectContent>
                      {allowClear && (
                        <SelectItem value={EMPTY_VALUE} className="text-xs text-muted-foreground">
                          {placeholder}
                        </SelectItem>
                      )}
                      {options.map((m) => {
                        const chips = modelCapabilityChips(m)
                          .map((c) => (c === "vision" ? "vision" : c === "json-schema" ? "schema" : c === "json-mode" ? "json" : c === "tool-choice" ? null : c))
                          .filter(Boolean)
                          .join(" · ");
                        const structured = modelStructuredOutputSummary(m);
                        return (
                          <SelectItem key={m.id} value={m.id} className="text-xs font-mono" suffix={modelPricingLabel(m)}>
                            {savedDisplayNames[m.id] || m.id}
                            {!modelAllowedForTask(m.id, taskValidationKey, isFallback)
                              ? " · unsupported for this task"
                              : !modelInPool(m.id, savedModelPool)
                                ? " · not in Model Pool"
                                : ""}
                            {chips ? ` · ${chips}` : ""}
                            {structured ? ` · ${structured}` : ""}
                            {!meetsReqs(m) && requirementLabel ? " · ⚠ missing requirements" : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                );
              }
              if (mode === "pool-empty") {
                return (
                  <div
                    aria-disabled="true"
                    className="flex h-8 max-w-xl items-center rounded-md border border-input bg-muted/40 px-3 text-xs text-muted-foreground"
                  >
                    No suitable model is ticked in Step 1 — Model Pool
                  </div>
                );
              }
              return (
                <Input
                  aria-label={ariaLabel}
                  value={value}
                  onChange={(e) => onValueChange(e.target.value)}
                  placeholder={loadingModels ? "Loading models…" : placeholder}
                  className="h-8 max-w-xl font-mono text-xs"
                  disabled={loadingModels}
                />
              );
            };

            return (
              <section
                key={feature.id}
                aria-label={feature.label}
                className={`space-y-2.5 rounded-md border bg-card p-4 ${borderClass}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{feature.label}</span>
                      {TASK_MODEL_BRIEFS[feature.id] && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-5 w-5 text-muted-foreground hover:text-foreground"
                          title={`Copy model-selection brief for ${feature.label}`}
                          aria-label={`Copy model-selection brief for ${feature.label}`}
                          onClick={() => void copyTaskBrief(feature.id, feature.label)}
                        >
                          <Copy className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{feature.description}</p>
                  </div>
                  <Badge variant="secondary" className="text-[11px] font-normal shrink-0">
                    {modeBadgeLabel(feature)}
                  </Badge>
                </div>

                {reqChips.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {reqChips.map((chip) => (
                      <Badge key={chip} variant="outline" className="text-[10px]">
                        Needs {chip}
                      </Badge>
                    ))}
                  </div>
                )}

                {!feature.connected && feature.storage !== "self_hosted" && (
                  <p className="text-xs text-muted-foreground">
                    Not switched over yet — still uses its old built-in model ({feature.legacyModelNote}). Choices saved here take effect once it is.
                  </p>
                )}

                {feature.storage === "self_hosted" && (
                  <p className="text-xs text-muted-foreground">
                    Not switched over yet — runs on the {feature.legacyModelNote} service rather than an external API provider.
                  </p>
                )}

                {feature.storage === "pool_direct" && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      Picks 2–5 models from Step 1 · Model Pool directly on the Vision Bake-Off screen.
                    </p>
                    {onNavigate && feature.navigateTarget && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1 text-xs"
                        onClick={() => onNavigate(feature.navigateTarget!.tab, feature.navigateTarget!.subTab)}
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open Vision Bake-Off
                      </Button>
                    )}
                  </div>
                )}

                {feature.connected && isSelectable && !currentVal && (
                  <p className="text-xs font-medium text-destructive">
                    Nothing chosen — this feature will not run.
                  </p>
                )}

                {unavailableModels.length > 0 && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    No longer in the Model Pool: {unavailableModels.join(", ")}. It remains selected until you choose a model ticked in Step 1.
                  </p>
                )}

                {isSelectable && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderSelect(
                        feature.label,
                        currentVal,
                        primaryOptions,
                        feature.defaultModel || "— choose a model —",
                        !feature.connected,
                        poolHidAll,
                        filteredList.length > 0,
                        false,
                        (val) => patchDraft(feature, { primary: val }),
                      )}
                      {currentCatalogMatch && (
                        <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                          {modelPricingLabel(currentCatalogMatch)}
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground">
                      {filteredList.length} eligible model{filteredList.length === 1 ? "" : "s"} available from Model Pool
                      {reqChips.length ? ` (needs ${reqChips.join(", ")})` : ""}.
                    </p>

                    {feature.id === "vision_tagging" && currentVal === "meta-direct/muse-spark-1.3-contributor" && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        Contributor pricing allows Meta to use submitted thumbnails, prompts, and model outputs to train its models.
                      </p>
                    )}

                    {feature.id === "vision_tagging" && currentVal.startsWith("google-direct/") && (
                      <p className="text-[11px] text-muted-foreground">
                        Uses the existing Google AI API key and the restart-safe provider batch path. Thumbnails and asset metadata are sent to Google Batch; Google stores batch results for 6 weeks by default before deleting them.
                      </p>
                    )}

                    {feature.id === "pdf_extraction" && currentVal.startsWith("scaledown/") && !configuredKeys.scaleDownKey && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">
                        No ScaleDown API key is saved. The selection is allowed, but every AI-vision page fails until you save the key in Step 1 — Model Pool.
                      </p>
                    )}

                    {currentVal && !currentAllowed && (
                      <p className="text-[11px] text-destructive">
                        This saved model is not supported by this task selector. Choose a model this task can use.
                      </p>
                    )}

                    {currentAllowed && !currentMeetsReqs && requirementLabel && (
                      <p className="text-[11px] text-destructive">
                        This model does not support {requirementLabel}; this task will fail.
                      </p>
                    )}

                    {feature.fallbackKey && (
                      <div className="space-y-1 border-t border-border/50 pt-2">
                        <Label className="text-xs text-muted-foreground">
                          Fallback model (on content filter / provider rejection)
                        </Label>
                        {renderSelect(
                          `${feature.label} fallback`,
                          fallbackVal,
                          fallbackOptions,
                          "None — mark as failed",
                          true,
                          poolHidAllFallback,
                          fallbackFiltered.length > 0,
                          true,
                          (val) => patchDraft(feature, { fallback: val }),
                        )}
                      </div>
                    )}

                    {feature.providerPinKey && (
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">
                          Pin OpenRouter endpoint (optional)
                        </Label>
                        <Input
                          aria-label="Pin OpenRouter endpoint"
                          value={draft.providerPin}
                          onChange={(e) => patchDraft(feature, { providerPin: e.target.value })}
                          placeholder="e.g. anthropic  (comma-separate for a short allow-list)"
                          className="h-8 max-w-xl font-mono text-xs"
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Provider slug(s) to force for this model. When set, fallbacks are disabled so a flaky endpoint hard-fails instead of silently rerouting. Leave blank for normal OpenRouter routing.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {dirty && (
                  <div className="flex justify-end gap-2 border-t border-border/60 pt-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={savingId === feature.id}
                      onClick={() => undoFeature(feature)}
                    >
                      Undo
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs"
                      disabled={savingId === feature.id}
                      onClick={() => void saveFeature(feature)}
                    >
                      {savingId === feature.id ? "Saving…" : "Save"}
                    </Button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ))}
    </div>
  );
}
