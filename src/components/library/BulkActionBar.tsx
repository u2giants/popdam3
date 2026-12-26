import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { StyleGroup } from "@/hooks/useStyleGroups";
import type { Enums } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { X, Sparkles, ArrowRightLeft, Loader2, CheckCircle2, AlertCircle, Square } from "lucide-react";
import { Constants } from "@/integrations/supabase/types";
import { toast } from "sonner";
import { usePersistentOperation } from "@/hooks/usePersistentOperation";
import { cn } from "@/lib/utils";
import { useState } from "react";

interface BulkActionBarProps {
  selectedGroups: StyleGroup[];
  onClearSelection: () => void;
  /**
   * "bar" = its own full-width row (roomy screens).
   * "inline" = chrome-less cluster folded into LibraryTopBar (compact chrome),
   *            so selection does not cost an extra row of vertical space.
   */
  variant?: "bar" | "inline";
}

export default function BulkActionBar({ selectedGroups, onClearSelection, variant = "bar" }: BulkActionBarProps) {
  const inline = variant === "inline";
  const queryClient = useQueryClient();
  const [workflowValue, setWorkflowValue] = useState<string>("");

  const op = usePersistentOperation("ai-tag-groups");

  // Start server-side AI tagging for selected groups
  const handleBulkAiTag = async () => {
    const groupIds = selectedGroups.map(g => g.id);
    // Count taggable assets for progress display
    const { count, error } = await supabase
      .from("assets")
      .select("id", { count: "exact", head: true })
      .in("style_group_id", groupIds)
      .eq("is_deleted", false)
      .not("thumbnail_url", "is", null);

    if (error) {
      toast.error("Failed to count assets", { description: error.message });
      return;
    }

    if (!count || count === 0) {
      toast.error("No taggable assets", { description: "Selected groups have no assets with thumbnails." });
      return;
    }

    await op.start({
      params: { type: "bulk-ai-tag-all", group_ids: groupIds, total: count },
      initialProgress: { tagged: 0, skipped: 0, failed: 0, total: count },
    });

    toast(`AI tagging ${count} asset${count !== 1 ? "s" : ""} across ${selectedGroups.length} group${selectedGroups.length !== 1 ? "s" : ""}…`);
  };

  // Invalidate queries when operation completes
  const progress = op.state.progress ?? {};
  const isRunning = op.isActive;
  const isDone = op.state.status === "completed";
  const isFailed = op.state.status === "failed";

  // Auto-invalidate on completion (once per transition)
  const prevDoneRef = useRef(false);
  useEffect(() => {
    if ((isDone || isFailed) && !prevDoneRef.current) {
      queryClient.invalidateQueries({ queryKey: ["style-groups"] });
    }
    prevDoneRef.current = isDone || isFailed;
  }, [isDone, isFailed, queryClient]);

  const total = (progress.total as number) || 0;
  const tagged = (progress.tagged as number) || 0;
  const skipped = (progress.skipped as number) || 0;
  const failed = (progress.failed as number) || 0;
  const processed = tagged + skipped + failed;
  const progressPercent = total > 0 ? Math.round((processed / total) * 100) : 0;

  // Bulk workflow change — update style_groups directly
  const bulkWorkflow = useMutation({
    mutationFn: async (status: string) => {
      const ids = selectedGroups.map((g) => g.id);
      const { data, error } = await supabase
        .from("style_groups")
        .update({ workflow_status: status as Enums<"workflow_status"> })
        .in("id", ids)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Update was blocked — you may not have permission to change workflow status");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["style-groups"] });
      toast(`Workflow updated for ${selectedGroups.length} group${selectedGroups.length !== 1 ? "s" : ""}`);
      setWorkflowValue("");
    },
    onError: (e) => {
      toast.error("Bulk update failed", { description: e.message });
    },
  });

  return (
    <div
      className={cn(
        "flex items-center",
        inline
          ? "gap-2 min-w-0"
          : "gap-3 border-b border-primary/30 bg-primary/5 px-4 py-2.5 animate-in slide-in-from-top duration-200",
      )}
    >
      {/* Selection count */}
      <div className="flex items-center gap-1.5">
        <Badge variant="default" className={inline ? "text-[11px] px-1.5 whitespace-nowrap" : "text-xs"}>
          {selectedGroups.length}
          {inline ? " sel." : ` group${selectedGroups.length !== 1 ? "s" : ""} selected`}
        </Badge>
        <Button variant="ghost" size="icon" className={inline ? "h-5 w-5" : "h-6 w-6"} onClick={onClearSelection}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {/* AI Tag button */}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            {isRunning ? (
              <Button
                variant="outline"
                size="sm"
                className={cn("gap-1.5", inline ? "h-7 px-2 text-xs" : "h-8")}
                onClick={() => op.stop()}
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className={cn("gap-1.5", inline ? "h-7 px-2 text-xs" : "h-8")}
                onClick={handleBulkAiTag}
                disabled={!op.isAdmin || op.isActive || selectedGroups.length === 0}
                title={selectedGroups.length === 0 ? "Select groups to AI tag" : op.isActive ? "AI tagging in progress..." : "AI tag selected groups"}
              >
                <Sparkles className="h-3.5 w-3.5" />
                AI Tag
              </Button>
            )}
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[240px] text-center">
            {isRunning
              ? "AI tagging is running server-side — safe to navigate away"
              : "Sends each asset's thumbnail to the AI model for automatic tagging (runs server-side)"}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      {/* Bulk workflow change */}
      <div className="flex items-center gap-1.5">
        {!inline && <ArrowRightLeft className="h-3.5 w-3.5 text-muted-foreground" />}
        <Select
          value={workflowValue}
          onValueChange={(v) => {
            setWorkflowValue(v);
            bulkWorkflow.mutate(v);
          }}
          disabled={bulkWorkflow.isPending}
        >
          <SelectTrigger className={cn("text-xs bg-background", inline ? "h-7 w-[130px]" : "h-8 w-[160px]")}>
            <SelectValue placeholder="Set workflow…" />
          </SelectTrigger>
          <SelectContent>
            {Constants.public.Enums.workflow_status.map((ws) => (
              <SelectItem key={ws} value={ws} className="text-xs capitalize">
                {ws.replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Progress indicator */}
      {(isRunning || isDone || isFailed) && (
        <div className={cn("flex items-center gap-2", inline ? "" : "ml-auto")}>
          {isRunning ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              <Progress value={progressPercent} className={cn("h-2", inline ? "w-16" : "w-32")} />
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                {processed}/{total}
              </span>
            </>
          ) : isDone ? (
            <div className="flex items-center gap-1.5 text-xs">
              <CheckCircle2 className="h-3.5 w-3.5 text-success" />
              <span className="text-success">
                Tagged {tagged}{failed > 0 ? `, ${failed} failed` : ""}
              </span>
              <Button variant="ghost" size="sm" className="h-5 px-1 text-xs" onClick={() => op.reset()}>
                Dismiss
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs">
              <AlertCircle className="h-3.5 w-3.5 text-warning" />
              <span className="text-warning">{op.state.error || "Failed"}</span>
              <Button variant="ghost" size="sm" className="h-5 px-1 text-xs" onClick={() => op.reset()}>
                Dismiss
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
