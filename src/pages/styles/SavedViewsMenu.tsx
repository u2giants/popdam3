import { Check, ChevronDown, Pencil, RotateCcw, Save, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { SavedViews } from "./useSavedViews";

/** The Views button: apply, update, rename, delete or reset a saved layout. */
export function SavedViewsMenu({ views }: { views: SavedViews }) {
  const { canSave, loading, savedViews, activeView, activeViewId, selectView, viewsMenuOpen, setViewsMenuOpen, openSaveViewDialog, openRenameViewDialog, updateView, deleteView } = views;
  return (
    <DropdownMenu open={viewsMenuOpen} onOpenChange={setViewsMenuOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-56">
          <Star className={cn("h-4 w-4", activeView && "fill-current text-amber-500")} />
          <span className="truncate">{activeView ? activeView.view_name : "Views"}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Saved views</DropdownMenuLabel>
        {loading ? (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">Loading…</div>
        ) : savedViews.length === 0 ? (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">No saved views yet.</div>
        ) : (
          savedViews.map((view) => (
            <div key={view.id} className="flex items-center gap-1 pr-1">
              <DropdownMenuItem
                className="min-w-0 flex-1"
                onClick={() => selectView(view)}
              >
                <Check className={cn("h-3.5 w-3.5 shrink-0", view.id === activeViewId ? "opacity-100" : "opacity-0")} />
                <span className="min-w-0 truncate">{view.view_name}</span>
              </DropdownMenuItem>
              <button
                type="button"
                title="Rename view"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  openRenameViewDialog(view);
                }}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Delete view"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  deleteView.mutate(view);
                }}
                className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={openSaveViewDialog} disabled={!canSave}>
          <Save className="h-3.5 w-3.5" />
          Save current view…
        </DropdownMenuItem>
        {activeView && (
          <DropdownMenuItem onClick={() => updateView.mutate(activeView)} disabled={updateView.isPending}>
            <Check className="h-3.5 w-3.5" />
            Update “{activeView.view_name}”
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => selectView(null)}>
          <RotateCcw className="h-3.5 w-3.5" />
          Reset to default
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
