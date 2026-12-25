import { useQuery } from "@tanstack/react-query";
import { Activity, Loader2, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { parseSearchEmbeddingHealth } from "@/lib/search-embedding-health";

const CORPUS_LABELS: Record<string, string> = {
  dam: "PopDAM pictures",
  popsg: "PopSG pages",
  dam_text: "PopDAM catalog text",
};

const lastIndexed = (value: string | null) =>
  value
    ? `last indexed ${new Date(value).toLocaleString("en-US", {
      timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
    })}`
    : "no indexing recorded yet";

export function SearchEmbeddingHealthCard() {
  const health = useQuery({
    queryKey: ["search-embedding-health"],
    meta: { showsOwnError: true },
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("dam-search-ai", { body: { action: "embedding-health" } });
      if (error) throw error;
      const rows = parseSearchEmbeddingHealth(data?.health);
      if (!rows) throw new Error("Search health returned an invalid answer");
      const known = rows.filter((row) => CORPUS_LABELS[row.corpus]);
      if (!known.length) throw new Error("Search health returned no known library");
      return known;
    },
    retry: 1,
    refetchInterval: 60_000,
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><Activity className="h-4 w-4" /> Search indexing health</CardTitle>
        <CardDescription>Whether new pictures and descriptions are still being added to search.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {health.isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading health…</div>
        ) : health.isError || !health.data ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-destructive">Search health is unavailable.</p>
            <Button size="sm" variant="outline" onClick={() => health.refetch()} disabled={health.isFetching}>
              <RefreshCw className={`mr-2 h-3.5 w-3.5 ${health.isFetching ? "animate-spin" : ""}`} /> Retry
            </Button>
          </div>
        ) : health.data.map((row) => (
          <div key={row.corpus} className="space-y-0.5">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="font-medium">{CORPUS_LABELS[row.corpus]}</span>
              {row.stale && <Badge variant="destructive">Stalled: no progress for over 2 hours</Badge>}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>{row.pending.toLocaleString()} waiting</span>
              <span>{row.errored.toLocaleString()} failed</span>
              <span>{lastIndexed(row.last_write)}</span>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
