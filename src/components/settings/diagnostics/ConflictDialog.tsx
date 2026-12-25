import { useQueryClient } from "@tanstack/react-query";
import { bulkOperationsQuery, useSaveBulkOperation } from "@/hooks/useBulkOperations";
import { useAdminApi } from "@/hooks/useAdminApi";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export interface ConflictState {
  isOpen: boolean;
  newOpKey: string;
  newOpName: string;
  activeOpKey: string;
  activeOpName: string;
  onStart: () => void;
  onQueue: () => void;
}

interface ConflictDialogProps {
  state: ConflictState | null;
  onClose: () => void;
}

export function ConflictDialog({ state, onClose }: ConflictDialogProps) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();
  const save = useSaveBulkOperation();

  return (
    <Dialog open={state?.isOpen ?? false} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Operation Conflict</DialogTitle>
          <DialogDescription>
            <span className="font-semibold text-foreground">{state?.activeOpName}</span> is currently running in the background. Only one bulk operation can run at a time.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex flex-col sm:flex-row gap-2">
          <Button
            variant="default"
            onClick={async () => {
              if (!state) return;
              try {
                // A fresh read, never the shared answer as it stands: this pauses a running job.
                const ops = await queryClient.fetchQuery({ ...bulkOperationsQuery(call), staleTime: 0 });
                const active = ops[state.activeOpKey];
                if (active) {
                  await save(state.activeOpKey, {
                    ...active,
                    status: "interrupted",
                    interruption_reason_code: "user_stop",
                    error: `Paused to run ${state.newOpName}`,
                    updated_at: new Date().toISOString(),
                  }, active.state_revision);
                }
              } catch {
                toast.error("Could not pause the active operation");
                return;
              }
              state.onStart();
              onClose();
            }}
          >
            Pause Active & Start New
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              state?.onQueue();
              toast.success(`${state?.newOpName} added to queue`);
              onClose();
            }}
          >
            Add to Queue
          </Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
