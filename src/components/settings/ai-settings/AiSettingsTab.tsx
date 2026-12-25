import { ExternalLink, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubTabBar } from "@/pages/settings/SettingsNav";
import { PopAdminEmbed } from "@/components/settings/PopAdminEmbed";
import { ConfigLoadError } from "@/components/settings/ConfigLoadError";
import { AiSettingsGeneralTab } from "./AiSettingsGeneralTab";
import { useAiSettingsData } from "./useAiSettingsData";

export type AiSettingsSubTab = "general" | "model-pool" | "ai-features" | "openrouter-providers";

const POP_ADMIN_AI_URL = "https://admin.designflow.app/ai-settings?app=popdam";

const AI_SETTINGS_TABS: Array<{ id: AiSettingsSubTab; label: string }> = [
  { id: "general", label: "General" },
  { id: "model-pool", label: "Step 1 · Model Pool" },
  { id: "ai-features", label: "Step 2 · AI Features" },
  { id: "openrouter-providers", label: "OpenRouter Providers" },
];

/**
 * Top-level Settings → AI Settings section.
 * Per-app Step 1 · Model Pool (provider API keys & allowed models), Step 2 · AI Features,
 * and company-wide OpenRouter Providers render inline from POP Admin Portal (`https://admin.designflow.app`).
 */
export default function AiSettingsTab({
  activeSubTab,
  onSubTabChange,
}: {
  activeSubTab: AiSettingsSubTab;
  onSubTabChange: (subTab: AiSettingsSubTab) => void;
  onNavigate?: (tab: string, subTab?: string) => void;
}) {
  const data = useAiSettingsData();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Sparkles className="h-5 w-5" /> AI Settings
          </h2>
          <p className="text-xs text-muted-foreground">
            Model Pool, provider API keys, and AI Feature model selection live in the POP Admin Portal.
          </p>
        </div>
        <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
          <a href={POP_ADMIN_AI_URL} target="_blank" rel="noopener noreferrer">
            Manage in POP Admin Portal
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      </div>

      <SubTabBar
        tabs={AI_SETTINGS_TABS}
        active={activeSubTab}
        onChange={(id) => onSubTabChange(id as AiSettingsSubTab)}
      />

      {data.configError && !data.configLoaded ? (
        <ConfigLoadError what="the AI settings" error={data.configError as Error} onRetry={data.retryConfig} />
      ) : null}

      {activeSubTab === "general" && (
        <AiSettingsGeneralTab
          configLoaded={data.configLoaded}
          configFailed={!!data.configError && !data.configLoaded}
          openAiDirect={data.openAiDirect}
          openAiRouteUpdatedAt={data.openAiRouteUpdatedAt}
        />
      )}

      {activeSubTab === "model-pool" && (
        <PopAdminEmbed
          path="/ai-settings"
          params={{ app: "popdam", tab: "model-pool", lockTab: "1" }}
          title="PopDAM Step 1 Model Pool"
        />
      )}

      {activeSubTab === "ai-features" && (
        <PopAdminEmbed
          path="/ai-settings"
          params={{ app: "popdam", tab: "ai-features", lockTab: "1" }}
          title="PopDAM Step 2 AI Features"
        />
      )}

      {activeSubTab === "openrouter-providers" && (
        <PopAdminEmbed
          path="/ai-settings"
          params={{ app: "popdam", tab: "openrouter-providers", lockTab: "1" }}
          title="OpenRouter Providers"
        />
      )}
    </div>
  );
}
