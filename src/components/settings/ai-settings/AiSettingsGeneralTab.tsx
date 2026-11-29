import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileCode2, Route, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useAdminApi } from "@/hooks/useAdminApi";
import { saveAgentModelCatalog } from "@/lib/ai-model-config-save";
import { AiTaggingInstructionsSection } from "../ApisTab";

const DEFAULT_MODELS_PLACEHOLDER = JSON.stringify(
  [
    { id: "gemini-flash", provider: "google", apiModel: "gemini-2.0-flash", displayName: "Gemini 2.0 Flash", capabilities: ["vision", "text"] },
    { id: "claude-haiku", provider: "anthropic", apiModel: "claude-haiku-4-5-20251001", displayName: "Claude Haiku 4.5", capabilities: ["vision", "text"] },
  ],
  null,
  2,
);

/**
 * General tab under Settings → AI Settings: OpenAI routing switch, custom AI
 * tagging instructions, and the agent model catalog JSON.
 */
export function AiSettingsGeneralTab({
  configLoaded,
  openAiDirect,
  savedModelsJson,
}: {
  configLoaded: boolean;
  openAiDirect: boolean;
  savedModelsJson: string;
}) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const [draftModelsJson, setDraftModelsJson] = useState<string | null>(null);
  const modelsJson = draftModelsJson ?? savedModelsJson;
  const jsonError = (() => {
    if (!modelsJson.trim()) return "";
    try {
      JSON.parse(modelsJson);
      return "";
    } catch {
      return "Invalid JSON";
    }
  })();
  const catalogDirty = configLoaded && draftModelsJson !== null && draftModelsJson !== savedModelsJson;

  const saveOpenAiRoute = useMutation({
    mutationFn: (direct: boolean) => call("set-config", { entries: { OPENAI_ROUTE: direct ? "direct" : "openrouter" } }),
    onSuccess: (_data, direct) => {
      toast.success(direct ? "OpenAI models now go directly to OpenAI" : "OpenAI models now go through OpenRouter");
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveCatalog = useMutation({
    mutationFn: (jsonText: string) => saveAgentModelCatalog(call, jsonText),
    onSuccess: () => {
      setDraftModelsJson(null);
      toast.success("Agent model catalog saved");
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">General</h3>
        <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
          Global AI routing options, custom tagging instructions, and the agent model catalog.
        </p>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Route className="h-4 w-4" /> Provider Routing
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-3 rounded-md border p-3">
            <div>
              <p className="text-xs font-semibold text-foreground">Send OpenAI models directly to OpenAI</p>
              <p className="text-[11px] text-muted-foreground">
                On: every OpenAI model uses the OpenAI API key saved in Step 1 · Model Pool. Off: OpenAI models go through OpenRouter. Other models are not affected.
              </p>
            </div>
            <Switch
              checked={openAiDirect}
              disabled={saveOpenAiRoute.isPending || !configLoaded}
              aria-label="Send OpenAI models directly to OpenAI"
              onCheckedChange={(direct) => saveOpenAiRoute.mutate(direct)}
            />
          </div>
        </CardContent>
      </Card>

      <AiTaggingInstructionsSection />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCode2 className="h-4 w-4" /> Agent Model Catalog (JSON)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          <p className="text-xs text-muted-foreground">
            Model catalog sent to bridge/Windows agents via heartbeat for PDF text extraction.
          </p>
          <Textarea
            aria-label="Agent Model Catalog JSON"
            value={modelsJson}
            onChange={(e) => setDraftModelsJson(e.target.value)}
            placeholder={DEFAULT_MODELS_PLACEHOLDER}
            className="min-h-[120px] resize-y font-mono text-xs"
            spellCheck={false}
          />
          {jsonError && <p className="text-xs text-destructive">{jsonError}</p>}
          <div className="flex justify-end gap-2">
            {catalogDirty && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                disabled={saveCatalog.isPending}
                onClick={() => setDraftModelsJson(null)}
              >
                Undo
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={!catalogDirty || !!jsonError || saveCatalog.isPending}
              onClick={() => saveCatalog.mutate(modelsJson)}
            >
              <Save className="h-3.5 w-3.5" />
              {saveCatalog.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
