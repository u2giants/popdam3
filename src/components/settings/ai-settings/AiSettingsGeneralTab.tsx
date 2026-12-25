import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Route } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useAdminApi } from "@/hooks/useAdminApi";
import { AiTaggingInstructionsSection } from "../ApisTab";

/**
 * General tab under Settings → AI Settings: OpenAI routing switch and custom AI
 * tagging instructions.
 */
export function AiSettingsGeneralTab({
  configLoaded,
  configFailed,
  openAiDirect,
  openAiRouteUpdatedAt,
}: {
  configLoaded: boolean;
  /** The saved settings could not be loaded: the routing switch is not shown at all. */
  configFailed: boolean;
  openAiDirect: boolean;
  /** When the route was last saved, or null if never: a save is refused if this has changed (#2183). */
  openAiRouteUpdatedAt: string | null;
}) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const saveOpenAiRoute = useMutation({
    mutationFn: (direct: boolean) => call("set-config", {
      entries: { OPENAI_ROUTE: direct ? "direct" : "openrouter" },
      expected_updated_at: { OPENAI_ROUTE: openAiRouteUpdatedAt },
    }),
    onSuccess: (_data, direct) => {
      toast.success(direct ? "OpenAI models now go directly to OpenAI" : "OpenAI models now go through OpenRouter");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin-config"] }),
  });

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">General</h3>
        <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
          Global AI routing options and custom tagging instructions.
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
            {!configFailed && (
              <Switch
                checked={openAiDirect}
                disabled={saveOpenAiRoute.isPending || !configLoaded}
                aria-label="Send OpenAI models directly to OpenAI"
                onCheckedChange={(direct) => saveOpenAiRoute.mutate(direct)}
              />
            )}
          </div>
        </CardContent>
      </Card>

      <AiTaggingInstructionsSection />
    </div>
  );
}
