import { ExternalLink, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SubTabBar } from "@/pages/settings/SettingsNav";
import { AiSettingsGeneralTab } from "./AiSettingsGeneralTab";
import { useAiSettingsData } from "./useAiSettingsData";

export type AiSettingsSubTab = "general" | "model-pool" | "ai-features";

const POP_ADMIN_AI_URL = "https://admin.designflow.app/ai-settings?app=popdam";

const AI_SETTINGS_TABS: Array<{ id: AiSettingsSubTab; label: string }> = [
  { id: "general", label: "General" },
  { id: "model-pool", label: "Step 1 · Model Pool" },
  { id: "ai-features", label: "Step 2 · AI Features" },
];

function PortalRedirectCard({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">{description}</p>
        <Button asChild size="sm" variant="default" className="gap-1.5 text-xs">
          <a href={POP_ADMIN_AI_URL} target="_blank" rel="noopener noreferrer">
            Open PopDAM AI Settings in POP Admin Portal
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * Top-level Settings → AI Settings section.
 * Per-app Step 1 · Model Pool (provider API keys & allowed models) and Step 2 · AI Features
 * are managed centrally in the POP Admin Portal (`https://admin.designflow.app/ai-settings?app=popdam`).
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
        <PortalRedirectCard
          title="Step 1 — Model Pool"
          description="Provider API keys (write-only AES-256-GCM encrypted) and PopDAM's allowed Model Pool are managed in POP Admin Portal."
        />
      )}

      {activeSubTab === "ai-features" && (
        <PortalRedirectCard
          title="Step 2 — AI Features"
          description="Per-feature model assignments for Image Tagging, ERP Classification, PDF Extraction, Rich PDF, Grid AI, and Master Data JEV are managed in POP Admin Portal."
        />
      )}
    </div>
  );
}
