import type { Json } from "@/integrations/supabase/types";

export interface PopSGTaggingStats {
  active_files: number;
  pending: number;
  running: number;
  completed: number;
  failed: number;
  with_tags: number;
  without_tags: number;
  rule_version: string | null;
  last_completed_at: string | null;
}

/** Read the result of `get_style_guide_tagging_stats`. A damaged result is an error, not zeros. */
export function parseTaggingStats(value: Json | undefined): PopSGTaggingStats {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Tagging statistics have an unexpected shape.");
  }
  const count = (key: string): number => {
    const stored = value[key];
    if (typeof stored !== "number") throw new Error(`Tagging statistics have no valid ${key}.`);
    return stored;
  };
  const text = (key: string): string | null => {
    const stored = value[key];
    return typeof stored === "string" ? stored : null;
  };
  return {
    active_files: count("active_files"),
    pending: count("pending"),
    running: count("running"),
    completed: count("completed"),
    failed: count("failed"),
    with_tags: count("with_tags"),
    without_tags: count("without_tags"),
    rule_version: text("rule_version"),
    last_completed_at: text("last_completed_at"),
  };
}
