import { Sparkles } from "lucide-react";
import { SubTabBar } from "@/pages/settings/SettingsNav";
import { AiFeaturesTab } from "./AiFeaturesTab";
import { AiModelPoolTab } from "./AiModelPoolTab";
import { AiSettingsGeneralTab } from "./AiSettingsGeneralTab";
import { useAiSettingsData } from "./useAiSettingsData";

export type AiSettingsSubTab = "general" | "model-pool" | "ai-features";

const AI_SETTINGS_TABS: Array<{ id: AiSettingsSubTab; label: string }> = [
  { id: "general", label: "General" },
  { id: "model-pool", label: "Step 1 · Model Pool" },
  { id: "ai-features", label: "Step 2 · AI Features" },
];

/**
 * Top-level Settings → AI Settings section matching DesignFlow's 3-tab
 * structure: General, Step 1 · Model Pool, and Step 2 · AI Features.
 */
export default function AiSettingsTab({
  activeSubTab,
  onSubTabChange,
  onNavigate,
}: {
  activeSubTab: AiSettingsSubTab;
  onSubTabChange: (subTab: AiSettingsSubTab) => void;
  onNavigate?: (tab: string, subTab?: string) => void;
}) {
  const data = useAiSettingsData();

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Sparkles className="h-5 w-5" /> AI Settings
        </h2>
        <p className="text-xs text-muted-foreground">AI models and options</p>
      </div>

      <SubTabBar
        tabs={AI_SETTINGS_TABS}
        active={activeSubTab}
        onChange={(id) => onSubTabChange(id as AiSettingsSubTab)}
      />

      {data.configError ? (
        <p className="text-xs text-destructive">
          Could not load AI configuration: {(data.configError as Error).message}
        </p>
      ) : null}

      {activeSubTab === "general" && (
        <AiSettingsGeneralTab
          configLoaded={data.configLoaded}
          openAiDirect={data.openAiDirect}
          savedModelsJson={data.savedModelsJson}
        />
      )}

      {activeSubTab === "model-pool" && (
        <AiModelPoolTab
          configLoaded={data.configLoaded}
          configuredKeys={data.configuredKeys}
          savedModelPool={data.savedModelPool}
          savedTaskModels={data.savedTaskModels}
          savedDisplayNames={data.savedDisplayNames}
          savedPdfVisionModel={data.savedPdfVisionModel}
          catalogModels={data.catalogModels}
          catalogWarning={data.catalogWarning}
          providerErrors={data.providerErrors}
          loadingModels={data.loadingModels}
          fetchingModels={data.fetchingModels}
          modelsError={data.modelsError}
          onRefreshCatalog={data.refreshCatalog}
        />
      )}

      {activeSubTab === "ai-features" && (
        <AiFeaturesTab
          configLoaded={data.configLoaded}
          configuredKeys={data.configuredKeys}
          savedModelPool={data.savedModelPool}
          savedTaskModels={data.savedTaskModels}
          savedDisplayNames={data.savedDisplayNames}
          savedPdfVisionModel={data.savedPdfVisionModel}
          catalogModels={data.catalogModels}
          loadingModels={data.loadingModels}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
