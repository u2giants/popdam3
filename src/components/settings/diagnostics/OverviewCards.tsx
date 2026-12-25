import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Database, Clock, Monitor, AlertTriangle, Activity,
  Loader2, CheckCircle2, XCircle, ChevronDown, Wrench, ExternalLink,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AgentInfo, Counts, ProcessingError, ScanProgress } from "./types";
import { timeAgo, AGENT_TYPE_LABELS, SENSITIVE_PATTERNS, categorizeKey } from "./types";

// ── Overview Cards ──────────────────────────────────────────────────

export function OverviewCards({ counts }: { counts: Counts }) {
  const cards = [
    { label: "Total Assets", value: counts.total_assets, icon: Database, color: "text-primary" },
    { label: "Pending AI Jobs", value: counts.pending_jobs, icon: Clock, color: "text-[hsl(var(--warning))]" },
    { label: "Pending Renders", value: counts.pending_renders, icon: Monitor, color: "text-[hsl(var(--info))]" },
    { label: "Error Assets", value: counts.error_assets, icon: AlertTriangle, color: counts.error_assets > 0 ? "text-destructive" : "text-muted-foreground" },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {cards.map((c) => (
        <Card key={c.label}>
          <CardContent className="p-4 flex items-center gap-3">
            <c.icon className={`h-5 w-5 shrink-0 ${c.color}`} />
            <div>
              <p className="text-2xl font-bold">{c.value.toLocaleString()}</p>
              <p className="text-xs text-muted-foreground">{c.label}</p>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ── Connected Agents ────────────────────────────────────────────────

export function ConnectedAgents({ agents }: { agents: AgentInfo[] }) {
  if (agents.length === 0) {
    return (
      <Card>
        <CardContent className="p-4 flex items-start gap-2 text-warning">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <p className="text-sm">No agents registered. The NAS Bridge Agent is not running.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Activity className="h-4 w-4" /> Connected Agents
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {[...agents].sort((a, b) => {
          const order: Record<string, number> = { bridge: 0, windows: 1 };
          return (order[a.type] ?? 2) - (order[b.type] ?? 2);
        }).map((agent) => {
          const isOn = agent.status === "online";
          return (
            <div key={agent.id} className="border border-border rounded-md p-3 space-y-2">
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${isOn ? "bg-[hsl(var(--success))]" : "bg-destructive"}`} />
                <span className="font-medium text-sm">{agent.name}</span>
                <Badge variant="secondary" className="text-xs">
                  {AGENT_TYPE_LABELS[agent.type] || agent.type}
                </Badge>
                <Badge variant={isOn ? "default" : "destructive"} className="text-xs">
                  {isOn ? "Online" : "Offline"}
                </Badge>
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                Last heartbeat: {timeAgo(agent.last_heartbeat)}
              </div>
              {isOn && agent.type === "bridge" && agent.last_counters && (
                <div className="text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-0.5">
                  <span>Files checked: <span className="text-foreground">{agent.last_counters.files_checked ?? 0}</span></span>
                  <span>Ingested: <span className="text-foreground">{agent.last_counters.ingested_new ?? 0}</span></span>
                  <span>Errors: <span className={agent.last_counters.errors > 0 ? "text-destructive font-semibold" : "text-foreground"}>{agent.last_counters.errors ?? 0}</span></span>
                </div>
              )}
              {agent.last_error && (
                <div className="bg-destructive/10 border border-destructive/30 rounded-md p-2 text-xs text-destructive font-mono">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold">Last Error</span>
                    {agent.last_error_at && (
                      <span className="text-[10px] text-muted-foreground flex items-center gap-1 font-sans">
                        <Clock className="h-3 w-3" />
                        {timeAgo(agent.last_error_at)} · {new Date(agent.last_error_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {agent.last_error}
                </div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

// ── Scan Status ─────────────────────────────────────────────────────

export function ScanStatusCard({ progress }: { progress: ScanProgress | null }) {
  if (!progress) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Loader2 className="h-4 w-4" /> Scan Status
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">No scan has run yet.</p>
        </CardContent>
      </Card>
    );
  }

  const status = progress.status || "idle";
  const isRunning = status === "running" || status === "scanning";
  const isCompleted = status === "completed" || status === "completed_with_warnings" || status === "done";
  const isCompletedWithErrors = status === "completed_with_errors";
  const isFailed = status === "failed" || status === "error";
  const counters = progress.counters;

  const truncatedPath = progress.current_path
    ? "…/" + progress.current_path.split("/").slice(-3).join("/")
    : null;

  const counterText = counters
    ? `${counters.files_checked ?? 0} files checked · ${counters.ingested_new ?? 0} new · ${counters.moved_detected ?? 0} moved · ${counters.errors ?? 0} errors · ${counters.unresolved_licensor ?? 0} missing licensors · ${counters.unresolved_property ?? 0} missing properties`
    : null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> :
           isCompleted ? <CheckCircle2 className="h-4 w-4 text-[hsl(var(--success))]" /> :
           isCompletedWithErrors ? <AlertTriangle className="h-4 w-4 text-[hsl(var(--warning))]" /> :
           isFailed ? <XCircle className="h-4 w-4 text-destructive" /> :
           <Clock className="h-4 w-4" />}
          Scan Status
          <Badge
            variant={isRunning ? "default" : isCompleted ? "secondary" : isFailed ? "destructive" : "outline"}
            className={isCompletedWithErrors ? "border-[hsl(var(--warning))] text-[hsl(var(--warning))]" : "ml-1"}
          >
            {isCompletedWithErrors ? "completed with errors" : status === "completed_with_warnings" ? "completed with warnings" : status}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {isRunning && truncatedPath && (
          <div className="text-xs text-muted-foreground">
            Currently scanning: <code className="font-mono text-foreground">{truncatedPath}</code>
          </div>
        )}
        {counterText && (
          <p className="text-sm text-muted-foreground">{counterText}</p>
        )}
        {(isCompleted || isCompletedWithErrors) && progress.updated_at && (
          <p className="text-xs text-muted-foreground">
            Completed {timeAgo(progress.updated_at)} · {new Date(progress.updated_at).toLocaleString()}
            {isCompletedWithErrors && (
              <>
                {" · "}
                <Link to="/settings/scan-diagnostics" className="underline underline-offset-2 hover:no-underline text-[hsl(var(--warning))]">
                  {counters?.errors ?? 0} file error{(counters?.errors ?? 0) !== 1 ? "s" : ""}, {counters?.unresolved_licensor ?? 0} missing licensors, {counters?.unresolved_property ?? 0} missing properties — view details
                </Link>
              </>
            )}
          </p>
        )}
        {isFailed && (
          <div className="bg-destructive/10 border border-destructive/30 rounded-md p-2 text-xs text-destructive">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-semibold">Scan Error</span>
              {progress.updated_at && (
                <span className="text-[10px] text-muted-foreground flex items-center gap-1 font-sans">
                  <Clock className="h-3 w-3" />
                  {timeAgo(progress.updated_at)} · {new Date(progress.updated_at).toLocaleString()}
                </span>
              )}
            </div>
            <p className="font-mono">{progress.error || "Scan failed"}</p>
            <Link
              to="/settings/scan-diagnostics"
              className="inline-flex items-center gap-1 mt-1.5 text-destructive underline underline-offset-2 hover:no-underline font-sans"
            >
              <ExternalLink className="h-3 w-3" /> View full diagnostics
            </Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ── Recent Errors ───────────────────────────────────────────────────

export function RecentErrors({ errors }: { errors: ProcessingError[] }) {
  if (errors.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-destructive" /> Recent Processing Errors
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Job Type</TableHead>
              <TableHead>Asset ID</TableHead>
              <TableHead>Error Message</TableHead>
              <TableHead>Time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {errors.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs font-mono">{e.job_type}</TableCell>
                <TableCell className="text-xs font-mono">{e.asset_id.slice(0, 8)}…</TableCell>
                <TableCell className="text-xs text-destructive max-w-[300px] truncate">{e.error_message || "—"}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{timeAgo(e.completed_at)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground">
          These are AI-tagging or render jobs that failed. They will be retried automatically on the next scan.
        </p>
      </CardContent>
    </Card>
  );
}

// ── Render Job Stats ────────────────────────────────────────────────

export function RenderJobStats() {
  const queryClient = useQueryClient();

  const { data, isError } = useQuery({
    queryKey: ["render-job-stats"],
    queryFn: async () => {
      const minus24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const [pendingRes, completed24hRes, failed24hRes] = await Promise.all([
        supabase.from("render_queue").select("id", { count: "exact", head: true }).in("status", ["pending", "claimed"]),
        supabase.from("render_queue").select("id", { count: "exact", head: true }).eq("status", "completed").gte("completed_at", minus24h),
        supabase.from("render_queue").select("id", { count: "exact", head: true }).eq("status", "failed").gte("completed_at", minus24h),
      ]);
      const failed = pendingRes.error ?? completed24hRes.error ?? failed24hRes.error;
      if (failed) throw failed;
      return {
        pending: pendingRes.count ?? 0,
        completed24h: completed24hRes.count ?? 0,
        failed24h: failed24hRes.count ?? 0,
      };
    },
    staleTime: Infinity,
  });
  const stats = isError ? undefined : data;

  useEffect(() => {
    const channel = supabase
      .channel("render-job-stats-realtime")
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "render_queue",
      }, () => queryClient.invalidateQueries({ queryKey: ["render-job-stats"] }))
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Monitor className="h-4 w-4" /> Render Jobs
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isError && <p className="text-sm text-destructive">Could not load render job counts.</p>}
        <div className="flex flex-wrap gap-6 text-sm">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[hsl(var(--info))]" />
            <span className="text-muted-foreground">Pending:</span>
            <span className="font-semibold text-foreground">{stats?.pending.toLocaleString() ?? "—"}</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[hsl(var(--success))]" />
            <span className="text-muted-foreground">Completed (24h):</span>
            <span className="font-semibold text-foreground">{stats?.completed24h.toLocaleString() ?? "—"}</span>
          </div>
          <div className="flex items-center gap-2">
            <XCircle className={`h-4 w-4 ${(stats?.failed24h ?? 0) > 0 ? "text-destructive" : "text-muted-foreground"}`} />
            <span className="text-muted-foreground">Failed (24h):</span>
            <span className={`font-semibold ${(stats?.failed24h ?? 0) > 0 ? "text-destructive" : "text-foreground"}`}>{stats?.failed24h.toLocaleString() ?? "—"}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Configuration Section ───────────────────────────────────────────

function ConfigValue({ k, value }: { k: string; value: unknown }) {
  const isSensitive = SENSITIVE_PATTERNS.test(k);

  if (isSensitive) {
    return <span className="text-muted-foreground italic">••••••••</span>;
  }

  if (typeof value === "object" && value !== null) {
    return (
      <Collapsible>
        <CollapsibleTrigger className="flex items-center gap-1 text-xs text-primary hover:underline cursor-pointer">
          <ChevronDown className="h-3 w-3" /> Expand
        </CollapsibleTrigger>
        <CollapsibleContent>
          <pre className="text-xs font-mono text-muted-foreground bg-muted/50 rounded-md p-2 mt-1 max-h-[200px] overflow-auto whitespace-pre-wrap">
            {JSON.stringify(value, null, 2)}
          </pre>
        </CollapsibleContent>
      </Collapsible>
    );
  }

  return <span className="text-foreground break-all">{String(value)}</span>;
}

export function ConfigurationSection({ config }: { config: Record<string, unknown> }) {
  const grouped: Record<string, [string, unknown][]> = {
    "Scan Config": [],
    "Storage": [],
    "Agent": [],
    "Windows Agent": [],
    "Other": [],
  };

  for (const [key, entry] of Object.entries(config)) {
    const val = (entry as { value?: unknown })?.value ?? entry;
    const cat = categorizeKey(key);
    grouped[cat].push([key, val]);
  }

  const nonEmpty = Object.entries(grouped).filter(([, entries]) => entries.length > 0);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Wrench className="h-4 w-4" /> Configuration
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {nonEmpty.map(([category, entries]) => (
          <div key={category}>
            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">{category}</h4>
            <div className="space-y-1.5">
              {entries.map(([key, val]) => (
                <div key={key} className="flex items-start gap-3 text-xs border-b border-border/50 pb-1.5">
                  <span className="text-primary font-semibold font-mono min-w-[220px] shrink-0">{key}</span>
                  <ConfigValue k={key} value={val} />
                </div>
              ))}
            </div>
          </div>
        ))}
        {nonEmpty.length === 0 && (
          <p className="text-sm text-muted-foreground">No configuration entries found.</p>
        )}
      </CardContent>
    </Card>
  );
}
