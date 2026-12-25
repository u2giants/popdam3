import { Sparkles, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AiTaggingSection } from "./diagnostics/AiTaggingSection";
import { ConflictDialog } from "./diagnostics/ConflictDialog";
import { QueueManagerDialog } from "./diagnostics/QueueManagerDialog";
import { useOperationLauncher } from "./diagnostics/useOperationLauncher";
import { CharacterStatsSection } from "./ApisTab";
import { SearchIndexCard } from "./SearchIndexCard";
import { SearchEmbeddingHealthCard } from "@/components/settings/diagnostics/SearchEmbeddingHealthCard";
import { ImageEmbedCard } from "./ImageEmbedCard";
import { SemanticFloorCard } from "./SemanticFloorCard";

export default function AiTaggingTab({
  onNavigate,
}: {
  onNavigate?: (tab: string, subTab?: string) => void;
}) {
  const {
    requestOp,
    conflictState,
    setConflictState,
    queuedItems,
    setQueuedItems,
    showQueue,
    setShowQueue,
  } = useOperationLauncher();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <Sparkles className="h-5 w-5" /> AI Tagging
        </h2>
        {queuedItems.length > 0 && (
          <Button variant="outline" size="sm" className="gap-1.5 h-7" onClick={() => setShowQueue(true)}>
            <ListOrdered className="h-3.5 w-3.5" /> Queue ({queuedItems.length})
          </Button>
        )}
      </div>

      <AiTaggingSection requestOp={requestOp} />
      <SearchIndexCard />
      <SearchEmbeddingHealthCard />
      <ImageEmbedCard />
      <SemanticFloorCard />
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-0.5">
            <p className="text-sm font-medium">AI Models, Keys &amp; Tagging Instructions</p>
            <p className="text-xs text-muted-foreground">
              Provider keys, the Model Pool, per-feature model assignments, and custom tagging instructions now live in AI Settings.
            </p>
          </div>
          {onNavigate && (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => onNavigate("ai-settings", "model-pool")}>
                Step 1 · Model Pool
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => onNavigate("ai-settings", "ai-features")}>
                Step 2 · AI Features
              </Button>
              <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => onNavigate("ai-settings", "general")}>
                General
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <CharacterStatsSection />

      <ConflictDialog state={conflictState} onClose={() => setConflictState(null)} />
      <QueueManagerDialog
        open={showQueue}
        onOpenChange={setShowQueue}
        queuedItems={queuedItems}
        onQueueChange={setQueuedItems}
      />
    </div>
  );
}
