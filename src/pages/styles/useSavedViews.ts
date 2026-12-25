import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgGridReact } from "ag-grid-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { toJson } from "@/lib/database-types";
import { activeViewStorageKey, fetchSavedViews } from "./api";
import type { configs } from "./columns";
import { toSavedView } from "./saved-view";
import type { SavedView, StyleRow } from "./types";

export type SavedViews = ReturnType<typeof useSavedViews>;

/**
 * Each person's named column layouts and filters. The last view used on a sheet is
 * remembered in this browser and applied once per sheet, so a later reload of the
 * list never undoes layout changes made since.
 */
export function useSavedViews({ gridRef, gridReady, active }: {
  gridRef: RefObject<AgGridReact<StyleRow>>;
  gridReady: boolean;
  active: (typeof configs)[number];
}) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [viewDialog, setViewDialog] = useState<{ mode: "save" | "rename"; viewId?: string } | null>(null);
  const [viewNameInput, setViewNameInput] = useState("");
  const [viewsMenuOpen, setViewsMenuOpen] = useState(false);
  const lastAppliedSheetRef = useRef<string | null>(null);

  const savedViewsQuery = useQuery({
    queryKey: ["style-tracker-views", user?.id, active.name],
    queryFn: () => fetchSavedViews(user?.id, active.name),
    enabled: Boolean(user?.id),
  });
  const savedViews = useMemo(() => savedViewsQuery.data ?? [], [savedViewsQuery.data]);
  const activeView = savedViews.find((view) => view.id === activeViewId) ?? null;

  const applyView = useCallback((view: SavedView | null) => {
    const api = gridRef.current?.api;
    if (!api) return;
    if (!view) {
      api.resetColumnState();
      api.setFilterModel(null);
      return;
    }
    if (Array.isArray(view.column_state) && view.column_state.length) {
      api.applyColumnState({ state: view.column_state, applyOrder: true });
    }
    api.setFilterModel(view.filter_model ?? null);
  }, [gridRef]);

  const selectView = useCallback(
    (view: SavedView | null) => {
      setActiveViewId(view?.id ?? null);
      try {
        if (view) window.localStorage.setItem(activeViewStorageKey(active.name), view.id);
        else window.localStorage.removeItem(activeViewStorageKey(active.name));
      } catch {
        // ignore storage failures (private mode, etc.)
      }
      applyView(view);
    },
    [active.name, applyView],
  );

  // Re-apply the remembered view when the grid mounts, when the sheet changes,
  // or once that sheet's saved views finish loading.
  useEffect(() => {
    const api = gridRef.current?.api;
    if (!api || !gridReady || savedViewsQuery.isFetching) return;
    if (lastAppliedSheetRef.current === active.name) return;
    lastAppliedSheetRef.current = active.name;
    let storedId: string | null = null;
    try {
      storedId = window.localStorage.getItem(activeViewStorageKey(active.name));
    } catch {
      storedId = null;
    }
    const view = savedViews.find((item) => item.id === storedId) ?? null;
    setActiveViewId(view?.id ?? null);
    applyView(view);
  }, [gridRef, gridReady, active.name, savedViews, savedViewsQuery.isFetching, applyView]);

  const captureViewState = () => {
    const api = gridRef.current?.api;
    if (!api) throw new Error("The grid is not ready yet.");
    return {
      column_state: toJson(api.getColumnState()),
      filter_model: toJson(api.getFilterModel()),
    };
  };

  const saveView = useMutation({
    mutationFn: async (name: string) => {
      if (!user?.id) throw new Error("You must be signed in to save a view.");
      const trimmed = name.trim();
      if (!trimmed) throw new Error("Enter a name for this view.");
      const { column_state, filter_model } = captureViewState();
      const { data, error } = await supabase
        .from("style_tracker_user_views")
        .insert({ user_id: user.id, source_sheet: active.name, view_name: trimmed, column_state, filter_model })
        .select("id, view_name, source_sheet, column_state, filter_model, updated_at")
        .single();
      if (error) throw error;
      return toSavedView(data);
    },
    onSuccess: (view) => {
      toast.success(`Saved view “${view.view_name}”`);
      setActiveViewId(view.id);
      try {
        window.localStorage.setItem(activeViewStorageKey(active.name), view.id);
      } catch {
        // ignore storage failures
      }
      setViewDialog(null);
      setViewNameInput("");
      queryClient.invalidateQueries({ queryKey: ["style-tracker-views", user?.id, active.name] });
    },
    onError: (error) => toast.error("Could not save view", { description: error.message }),
  });

  const updateView = useMutation({
    mutationFn: async (view: SavedView) => {
      const { column_state, filter_model } = captureViewState();
      const { error } = await supabase
        .from("style_tracker_user_views")
        .update({ column_state, filter_model })
        .eq("id", view.id);
      if (error) throw error;
      return view;
    },
    onSuccess: (view) => {
      toast.success(`Updated “${view.view_name}”`);
      queryClient.invalidateQueries({ queryKey: ["style-tracker-views", user?.id, active.name] });
    },
    onError: (error) => toast.error("Could not update view", { description: error.message }),
  });

  const renameView = useMutation({
    mutationFn: async ({ view, name }: { view: SavedView; name: string }) => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error("Enter a name for this view.");
      const { error } = await supabase
        .from("style_tracker_user_views")
        .update({ view_name: trimmed })
        .eq("id", view.id);
      if (error) throw error;
      return trimmed;
    },
    onSuccess: (name) => {
      toast.success(`Renamed view to “${name}”`);
      setViewDialog(null);
      setViewNameInput("");
      queryClient.invalidateQueries({ queryKey: ["style-tracker-views", user?.id, active.name] });
    },
    onError: (error) => toast.error("Could not rename view", { description: error.message }),
  });

  const deleteView = useMutation({
    mutationFn: async (view: SavedView) => {
      const { error } = await supabase.from("style_tracker_user_views").delete().eq("id", view.id);
      if (error) throw error;
      return view;
    },
    onSuccess: (view) => {
      toast.success(`Deleted “${view.view_name}”`);
      if (activeViewId === view.id) {
        setActiveViewId(null);
        try {
          window.localStorage.removeItem(activeViewStorageKey(active.name));
        } catch {
          // ignore storage failures
        }
      }
      queryClient.invalidateQueries({ queryKey: ["style-tracker-views", user?.id, active.name] });
    },
    onError: (error) => toast.error("Could not delete view", { description: error.message }),
  });

  const openSaveViewDialog = () => {
    setViewsMenuOpen(false);
    setViewNameInput("");
    setViewDialog({ mode: "save" });
  };

  const openRenameViewDialog = (view: SavedView) => {
    setViewsMenuOpen(false);
    setViewNameInput(view.view_name);
    setViewDialog({ mode: "rename", viewId: view.id });
  };

  const closeViewDialog = () => {
    setViewDialog(null);
    setViewNameInput("");
  };

  const submitViewDialog = () => {
    if (!viewDialog) return;
    if (viewDialog.mode === "save") {
      saveView.mutate(viewNameInput);
      return;
    }
    const target = savedViews.find((item) => item.id === viewDialog.viewId);
    if (target) renameView.mutate({ view: target, name: viewNameInput });
  };

  return {
    canSave: Boolean(user), loading: savedViewsQuery.isLoading, savedViews, activeView, activeViewId, selectView,
    viewsMenuOpen, setViewsMenuOpen, openSaveViewDialog, openRenameViewDialog, updateView, deleteView,
    viewDialog, viewNameInput, setViewNameInput, closeViewDialog, submitViewDialog,
    submitting: saveView.isPending || renameView.isPending,
  };
}
