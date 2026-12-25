import { Pencil, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SavedViews } from "./useSavedViews";

/** Names a new saved view, or renames an existing one. */
export function SavedViewDialog({ views, sheetLabel }: { views: SavedViews; sheetLabel: string }) {
  const { viewDialog, viewNameInput, setViewNameInput, closeViewDialog, submitViewDialog, submitting } = views;
  return (
    <Dialog
      open={Boolean(viewDialog)}
      onOpenChange={(open) => {
        if (!open) closeViewDialog();
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            {viewDialog?.mode === "rename" ? <Pencil className="h-4 w-4 text-primary" /> : <Save className="h-4 w-4 text-primary" />}
            {viewDialog?.mode === "rename" ? "Rename view" : "Save view"}
          </DialogTitle>
          <DialogDescription>
            {viewDialog?.mode === "rename"
              ? "Give this saved view a new name."
              : `Save the current column layout, order, sizing, and filters for ${sheetLabel}.`}
          </DialogDescription>
        </DialogHeader>
        <div className="py-1">
          <Input
            autoFocus
            value={viewNameInput}
            onChange={(event) => setViewNameInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submitViewDialog();
              }
            }}
            placeholder="e.g. Concept pipeline"
          />
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            size="sm"
            onClick={closeViewDialog}
          >
            Cancel
          </Button>
          <Button size="sm" onClick={submitViewDialog} disabled={!viewNameInput.trim() || submitting}>
            {viewDialog?.mode === "rename" ? "Rename" : "Save view"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
