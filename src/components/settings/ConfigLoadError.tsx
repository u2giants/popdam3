import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { FailedAdminConfig, LoadingAdminConfig } from "@/hooks/useAdminConfig";

/** Shown in place of a form whose saved values could not be loaded. It offers no way to save. */
export function ConfigLoadError({ what, error, onRetry }: { what: string; error: Error; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-4">
      <div className="flex min-w-0 items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">Could not load {what}</p>
          <p className="text-xs text-muted-foreground">
            Nothing has been changed. Editing is off until the saved values load.
          </p>
          <p className="break-words text-xs text-muted-foreground">{error.message}</p>
        </div>
      </div>
      <Button size="sm" variant="outline" onClick={onRetry}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Retry
      </Button>
    </div>
  );
}

/** The card shown until settings are ready: "Loading..." or what failed, with Retry. */
export function ConfigNotReady({ what, config }: { what: string; config: LoadingAdminConfig | FailedAdminConfig }) {
  return (
    <Card>
      <CardContent className="py-6">
        {config.status === "failed"
          ? <ConfigLoadError what={what} error={config.error} onRetry={config.retry} />
          : <p className="text-sm text-muted-foreground">Loading...</p>}
      </CardContent>
    </Card>
  );
}
