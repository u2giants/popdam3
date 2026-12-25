import { useState } from "react";
import { Globe, RefreshCw, ChevronDown, ChevronRight, Sparkles, Save, BarChart3 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAdminApi } from "@/hooks/useAdminApi";
import { useAdminConfig, type ReadyAdminConfig } from "@/hooks/useAdminConfig";
import { ConfigLoadError } from "@/components/settings/ConfigLoadError";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

// ── Taxonomy API Section ────────────────────────────────────────────

interface PropertyRow {
  id: string;
  name: string;
  external_id: string | null;
  characters: { id: string; name: string }[];
}

function TaxonomyApiSection() {
  const [expandedLicensor, setExpandedLicensor] = useState<string | null>(null);
  const [expandedProperty, setExpandedProperty] = useState<string | null>(null);

  const { data: taxonomyData, isLoading } = useQuery({
    queryKey: ["taxonomy-data"],
    queryFn: async () => {
      async function fetchAll(schema: "core" | "public", table: string, select: string, orderCol: string) {
        const PAGE = 1000;
        const all: Record<string, unknown>[] = [];
        let from = 0;
        while (true) {
          const client = schema === "core" ? (supabase as any).schema("core") : (supabase as any);
          let query = client.from(table).select(select);
          for (const col of orderCol.split(",")) query = query.order(col);
          const { data, error } = await query.range(from, from + PAGE - 1);
          if (error) throw error;
          if (!data || data.length === 0) break;
          all.push(...(data as unknown as Record<string, unknown>[]));
          if (data.length < PAGE) break;
          from += PAGE;
        }
        return all;
      }

      const [licensors, properties, characters] = await Promise.all([
        fetchAll("core", "licensor", "id, name, external_id:code", "name"),
        fetchAll("core", "property", "id, name, external_id:code, licensor_id", "name"),
        fetchAll("core", "property_character_associations", "property_id, is_current, character:character_id(id, name, status)", "property_id,character_id"),
      ]);

      const charsByProp = new Map<string, { id: string; name: string }[]>();
      for (const link of characters) {
        const c = link.character as { id: string; name: string; status: string | null } | null;
        if (link.is_current === false || !c || ["archived", "deleted"].includes(c.status ?? "")) continue;
        const pid = link.property_id as string;
        const list = charsByProp.get(pid) || [];
        list.push({ id: c.id, name: c.name });
        charsByProp.set(pid, list);
      }

      for (const list of charsByProp.values()) list.sort((a, b) => a.name.localeCompare(b.name));

      const propsByLic = new Map<string, PropertyRow[]>();
      for (const p of properties) {
        const lid = p.licensor_id as string;
        const list = propsByLic.get(lid) || [];
        list.push({ id: p.id as string, name: p.name as string, external_id: p.external_id as string | null, characters: charsByProp.get(p.id as string) || [] });
        propsByLic.set(lid, list);
      }

      return licensors.map((lic) => ({
        id: lic.id as string,
        name: lic.name as string,
        external_id: lic.external_id as string | null,
        properties: propsByLic.get(lic.id as string) || [],
      }));
    },
  });

  const licensors = taxonomyData || [];
  const totalProps = licensors.reduce((s, l) => s + l.properties.length, 0);
  const totalChars = licensors.reduce((s, l) => s + l.properties.reduce((ps, p) => ps + p.characters.length, 0), 0);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Globe className="h-4 w-4" /> Shared Taxonomy (Licensors / Properties / Characters)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-3 text-xs">
          <Badge variant="secondary" className="font-mono">{licensors.length} Licensors</Badge>
          <Badge variant="secondary" className="font-mono">{totalProps} Properties</Badge>
          <Badge variant="secondary" className="font-mono">{totalChars} Characters</Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          Licensors and properties are read-only shared master data from <code>core.licensor</code> and <code>core.property</code>. DesignFlow owns the canonical feed.
        </p>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading taxonomy data...</p>
        ) : licensors.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">No canonical taxonomy data is available.</p>
        ) : (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Canonical Data</p>
            {licensors.map((lic) => {
              const licExpanded = expandedLicensor === lic.id;
              const charCount = lic.properties.reduce((s, p) => s + p.characters.length, 0);
              return (
                <div key={lic.id}>
                  <button
                    className="flex items-center gap-2 w-full text-left px-2 py-1.5 rounded hover:bg-muted/50 transition-colors"
                    onClick={() => setExpandedLicensor(licExpanded ? null : lic.id)}
                  >
                    {licExpanded ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                    <span className="text-sm font-medium">{lic.name}</span>
                    <span className="text-xs text-muted-foreground ml-auto">
                      {lic.properties.length} properties · {charCount} characters
                    </span>
                  </button>
                  {licExpanded && (
                    <div className="ml-5 border-l border-border pl-3 space-y-0.5">
                      {lic.properties.map((prop) => {
                        const propExpanded = expandedProperty === prop.id;
                        return (
                          <div key={prop.id}>
                            <button
                              className="flex items-center gap-2 w-full text-left px-2 py-1 rounded hover:bg-muted/50 transition-colors"
                              onClick={() => setExpandedProperty(propExpanded ? null : prop.id)}
                            >
                              {prop.characters.length > 0 ? (
                                propExpanded ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />
                              ) : (
                                <span className="w-3" />
                              )}
                              <span className="text-xs">{prop.name}</span>
                              {prop.characters.length > 0 && (
                                <span className="text-[10px] text-muted-foreground ml-auto">{prop.characters.length} chars</span>
                              )}
                            </button>
                            {propExpanded && prop.characters.length > 0 && (
                              <div className="ml-5 border-l border-border/50 pl-3 py-0.5">
                                <div className="flex flex-wrap gap-1">
                                  {prop.characters.map((char) => (
                                    <Badge key={char.id} variant="secondary" className="text-[10px] font-normal">{char.name}</Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ── AI Tagging Instructions Section ─────────────────────────────────

const MAX_INSTRUCTIONS_LENGTH = 2000;

const TAGGING_KEYS = {
  TAGGING_INSTRUCTIONS: "string",
} as const;

export function AiTaggingInstructionsSection() {
  const config = useAdminConfig(TAGGING_KEYS);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Sparkles className="h-4 w-4" /> AI Tagging Instructions
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          These instructions are sent to the AI on every tag operation. Use them to teach the AI about your products, naming conventions, and tagging preferences.
        </p>
        {config.status === "failed" && (
          <ConfigLoadError what="the tagging instructions" error={config.error} onRetry={config.retry} />
        )}
        {config.status === "loading" && <p className="text-sm text-muted-foreground">Loading...</p>}
        {config.status === "ready" && <TaggingInstructionsForm config={config} />}
      </CardContent>
    </Card>
  );
}

function TaggingInstructionsForm({ config }: { config: ReadyAdminConfig<typeof TAGGING_KEYS> }) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();
  const savedValue = config.value("TAGGING_INSTRUCTIONS") ?? "";
  const [instructions, setInstructions] = useState(savedValue);
  const [saving, setSaving] = useState(false);

  const isDirty = instructions !== savedValue;

  async function save() {
    setSaving(true);
    try {
      await call("set-config", { entries: { TAGGING_INSTRUCTIONS: instructions } });
      queryClient.invalidateQueries({ queryKey: ["admin-config", "TAGGING_INSTRUCTIONS"] });
      toast.success("Tagging instructions saved");
    } catch (e: any) {
      toast.error(e.message || "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Textarea
        value={instructions}
        onChange={(e) => {
          if (e.target.value.length <= MAX_INSTRUCTIONS_LENGTH) {
            setInstructions(e.target.value);
          }
        }}
        placeholder={`Enter custom tagging instructions for your organization.\n\nExamples:\n- Files with 'BGM' in the SKU are bedroom decor items\n- 'foam wall decor' should always be tagged: foam, wall-decor, 3d\n- When you see Snoopy lying on his doghouse, tag as: snoopy-sleeping\n- Products showing a room scene should be tagged: lifestyle\n- Art files showing characters only (no background) tag as: character-only`}
        className="min-h-[160px] text-sm font-mono bg-background"
      />
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {instructions.length} / {MAX_INSTRUCTIONS_LENGTH}
        </span>
        <Button
          size="sm"
          className="gap-1.5"
          onClick={save}
          disabled={saving || !isDirty}
          title={!isDirty ? "No unsaved changes" : saving ? "Saving…" : undefined}
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? "Saving…" : "Save Instructions"}
        </Button>
      </div>
    </>
  );
}

// ── Character Stats Section ──────────────────────────────────────────

export function CharacterStatsSection() {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();
  const [threshold, setThreshold] = useState(3);

  const { data: charStats, error: charStatsError } = useQuery({
    queryKey: ["character-stats"],
    meta: { showsOwnError: true },
    queryFn: async () => {
      const [total, priority] = await Promise.all([
        // Counts come from the shared character list (core.character) and
        // PopDAM's usage table keyed by it (dam.character_usage, read via api.dam_character_usage), #1301.
        (supabase as any).schema("core").from("character").select("id", { count: "exact", head: true }).not("status", "in", "(archived,deleted)"),
        (supabase as any).schema("api").from("dam_character_usage").select("core_character_id", { count: "exact", head: true }).eq("is_priority", true),
      ]);
      // supabase-js reports a failed read in `error`; never show it as zero (#1313).
      const failed = total.error ?? priority.error;
      if (failed) throw new Error(failed.message || "Character counts could not be read");
      return { total: total.count ?? 0, priority: priority.count ?? 0 };
    },
  });

  const rebuildMutation = useMutation({
    mutationFn: () => call("rebuild-character-stats", { threshold }),
    onSuccess: (data) => {
      toast.success(`${data.priority_characters} priority characters flagged (threshold: ${data.threshold}+ assets)`);
      queryClient.invalidateQueries({ queryKey: ["character-stats"] });
      queryClient.invalidateQueries({ queryKey: ["taxonomy-data"] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <BarChart3 className="h-4 w-4" /> Character Priority Stats
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Characters appearing frequently in tagged assets are flagged as "priority" and sent to the AI first for more accurate matching. Run this after a full scan + AI tag pass.
        </p>
        <div className="flex items-center gap-3">
          <Badge variant="secondary" className="font-mono text-xs">
            {charStats?.priority ?? "—"} priority
          </Badge>
          <span className="text-xs text-muted-foreground">out of</span>
          <Badge variant="outline" className="font-mono text-xs">
            {charStats?.total ?? "—"} total characters
          </Badge>
        </div>
        {charStatsError && (
          <p role="alert" className="text-xs text-destructive">Could not load character counts: {charStatsError.message}</p>
        )}
        <div className="flex items-center gap-3">
          <Label className="text-xs whitespace-nowrap">Flag characters appearing in</Label>
          <Input
            type="number"
            min={1}
            max={20}
            value={threshold}
            onChange={(e) => setThreshold(Math.max(1, Math.min(20, parseInt(e.target.value) || 3)))}
            className="w-16 h-8 text-sm text-center font-mono"
          />
          <Label className="text-xs whitespace-nowrap">or more assets as priority</Label>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() => rebuildMutation.mutate()}
          disabled={rebuildMutation.isPending} title={rebuildMutation.isPending ? "Rebuilding…" : undefined}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${rebuildMutation.isPending ? "animate-spin" : ""}`} />
          {rebuildMutation.isPending ? "Rebuilding…" : "Rebuild Stats"}
        </Button>
      </CardContent>
    </Card>
  );
}

// ── Export ───────────────────────────────────────────────────────────

export default function ApisTab() {
  return (
    <div className="space-y-4">
      <TaxonomyApiSection />
    </div>
  );
}
