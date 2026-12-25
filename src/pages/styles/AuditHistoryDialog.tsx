import { useQuery } from "@tanstack/react-query";
import { Clock3 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchCellAuditLog } from "./api";
import { auditDescription, auditTitle, columnLabel, formatAuditTime } from "./helpers";
import type { AuditCell } from "./types";

/** Who changed one Master Data cell, and when. Open while a cell is given. */
export function AuditHistoryDialog({ cell, onClose }: { cell: AuditCell | null; onClose: () => void }) {
  const cellAuditQuery = useQuery({
    meta: { showsOwnError: true },
    queryKey: ["style-cell-audit", cell?.row.id, cell?.column.letter],
    queryFn: () => fetchCellAuditLog(cell),
    enabled: Boolean(cell),
  });
  const auditRows = cellAuditQuery.data ?? [];

  return (
    <Dialog open={Boolean(cell)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Clock3 className="h-4 w-4 text-primary" />
            Audit History
          </DialogTitle>
          <DialogDescription>
            {cell ? `${columnLabel(cell.row.source_sheet, cell.column.letter)} · Row ${cell.row.source_row_number ?? ""}` : "Cell change history"}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">
          {cellAuditQuery.isLoading && <div className="text-sm text-muted-foreground">Loading history...</div>}
          {cellAuditQuery.isError && <div className="text-sm text-destructive">Could not load audit history.</div>}
          {!cellAuditQuery.isLoading && !cellAuditQuery.isError && auditRows.length === 0 && <div className="text-sm text-muted-foreground">No changes recorded for this cell yet.</div>}
          <div className="space-y-3">
            {auditRows.map((entry) => (
              <div key={entry.id} className="rounded-md border border-border bg-background p-3">
                <div className="text-sm font-medium text-foreground">{auditTitle(entry)}</div>
                <div className="mt-1 text-xs text-muted-foreground">{auditDescription(entry)}</div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                  <span>{entry.changed_by_label ?? "Unknown user"}</span>
                  <span>{formatAuditTime(entry.changed_at)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
