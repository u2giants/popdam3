import { useState } from "react";
import { ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionsSection } from "./diagnostics/ActionsSection";
import { StyleGroupsSection } from "./diagnostics/StyleGroupsSection";
import { ConflictDialog } from "./diagnostics/ConflictDialog";
import { QueueManagerDialog } from "./diagnostics/QueueManagerDialog";
import { useOperationLauncher } from "./diagnostics/useOperationLauncher";

export default function OperationsTab() {
  const {
    requestOp,
    conflictState,
    setConflictState,
    queuedItems,
    setQueuedItems,
    showQueue,
    setShowQueue,
  } = useOperationLauncher();

  const [subTab, setSubTab] = useState<"bulk" | "maintenance">("bulk");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 border-b border-border pb-2">
          {[
            { id: "bulk" as const, label: "Bulk Jobs" },
            { id: "maintenance" as const, label: "Maintenance" },
          ].map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 text-sm rounded-md transition-colors ${subTab === id ? "bg-muted text-foreground font-medium" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {queuedItems.length > 0 && (
          <Button variant="outline" size="sm" className="gap-1.5 h-7" onClick={() => setShowQueue(true)}>
            <ListOrdered className="h-3.5 w-3.5" /> Queue ({queuedItems.length})
          </Button>
        )}
      </div>

      {subTab === "bulk" && <StyleGroupsSection requestOp={requestOp} />}
      {subTab === "maintenance" && <ActionsSection onRefresh={() => {}} requestOp={requestOp} />}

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
