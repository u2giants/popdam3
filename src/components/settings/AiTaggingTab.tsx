import { useState, useCallback, useEffect } from "react";
import { Sparkles, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAdminApi } from "@/hooks/useAdminApi";
import type { OperationState } from "@/hooks/usePersistentOperation";
import type { RequestOpFn } from "./diagnostics/types";
import { OP_NAMES, getLane, OP_CONFLICTS } from "./diagnostics/types";
import { AiTaggingSection } from "./diagnostics/AiTaggingSection";
import { ConflictDialog, type ConflictState } from "./diagnostics/ConflictDialog";
import { QueueManagerDialog } from "./diagnostics/QueueManagerDialog";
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
  const { call } = useAdminApi();
  const [conflictState, setConflictState] = useState<ConflictState | null>(null);
  const [showQueue, setShowQueue] = useState(false);
  const [queuedItems, setQueuedItems] = useState<[string, OperationState][]>([]);

  const requestOp: RequestOpFn = useCallback(async (opKey, opName, startFn, queueFn) => {
    try {
      const res = await call("get-config", { keys: ["BULK_OPERATIONS"] });
      const ops = (res?.config?.BULK_OPERATIONS?.value ?? res?.config?.BULK_OPERATIONS) as Record<string, OperationState> | undefined;
      const myLane = getLane(opKey);
      const myCrossConflicts = OP_CONFLICTS[opKey] ?? [];

      // 1. Same-lane conflict: another op in this lane is running or queued.
      const sameLaneEntry = ops
        ? Object.entries(ops).find(([k, op]) =>
            k !== opKey &&
            getLane(k) === myLane &&
            (op.status === "running" || op.status === "queued"),
          )
        : null;

      // 2. Cross-lane conflict: an op in a different lane that cannot run
      //    alongside this one is currently running or queued.
      const crossLaneEntry = ops
        ? Object.entries(ops).find(([k, op]) =>
            myCrossConflicts.includes(k) &&
            (op.status === "running" || op.status === "queued"),
          )
        : null;

      const activeEntry = sameLaneEntry ?? crossLaneEntry;
      if (activeEntry) {
        setConflictState({
          isOpen: true,
          newOpKey: opKey,
          newOpName: opName,
          activeOpKey: activeEntry[0],
          activeOpName: OP_NAMES[activeEntry[0]] || activeEntry[0],
          onStart: startFn,
          onQueue: queueFn,
        });
      } else {
        startFn();
      }
    } catch {
      startFn();
    }
  }, [call]);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      try {
        const res = await call("get-config", { keys: ["BULK_OPERATIONS"] });
        if (!mounted) return;
        const ops = (res?.config?.BULK_OPERATIONS?.value ?? res?.config?.BULK_OPERATIONS) as Record<string, OperationState> | undefined;
        if (ops) {
          const items = Object.entries(ops)
            .filter(([_, op]) => op.status === "queued")
            .sort((a, b) => (a[1].queue_position || 0) - (b[1].queue_position || 0));
          setQueuedItems(items);
        } else {
          setQueuedItems([]);
        }
      } catch { /* ignore */ }
    };
    poll();
    const timer = setInterval(poll, 5000);
    return () => { mounted = false; clearInterval(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
