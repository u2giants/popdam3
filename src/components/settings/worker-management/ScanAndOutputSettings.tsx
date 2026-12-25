import { useState } from "react";
import { Trash2, Save, Gauge, Calendar as CalendarIcon, Loader2, RefreshCw } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAdminApi } from "@/hooks/useAdminApi";
import { useAdminConfig, type ReadyAdminConfig } from "@/hooks/useAdminConfig";
import { ConfigNotReady } from "@/components/settings/ConfigLoadError";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { SpacesConfigSettings, FolderManager } from "./SpacesAndFolders";
import { ResourceGuardSettings, PollingConfig } from "./ResourceAndPolling";

const MAX_BATCH_LOOPS = 10_000;

const DATE_KEYS = {
  SCAN_MIN_DATE: "string",
  THUMBNAIL_MIN_DATE: "string",
} as const;

export function DateCutoffSettings() {
  const config = useAdminConfig(DATE_KEYS, "DATE_CUTOFFS");
  if (config.status !== "ready") return <ConfigNotReady what="the date cutoffs" config={config} />;
  return <DateCutoffForm config={config} />;
}

function DateCutoffForm({ config }: { config: ReadyAdminConfig<typeof DATE_KEYS> }) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const currentScan = config.value("SCAN_MIN_DATE") ?? "2010-01-01";
  const currentThumb = config.value("THUMBNAIL_MIN_DATE") ?? "2020-01-01";

  const [scanDate, setScanDate] = useState<string | null>(null);
  const [thumbDate, setThumbDate] = useState<string | null>(null);

  const scanVal = scanDate ?? currentScan;
  const thumbVal = thumbDate ?? currentThumb;
  const dirty = scanDate !== null || thumbDate !== null;

  const saveMutation = useMutation({
    mutationFn: () => {
      const entries: Record<string, string> = {};
      if (scanDate !== null) entries.SCAN_MIN_DATE = scanDate;
      if (thumbDate !== null) entries.THUMBNAIL_MIN_DATE = thumbDate;
      return call("set-config", { entries });
    },
    onSuccess: () => {
      toast.success("Date cutoffs saved");
      setScanDate(null);
      setThumbDate(null);
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e) => toast.error(e.message),
  });

  const [isPurging, setIsPurging] = useState(false);

  const { data: purgePreview } = useQuery({
    queryKey: ["purge-preview", thumbVal],
    queryFn: async () => {
      const result = await call("purge-old-assets-preview", { cutoff_date: thumbVal });
      return Number(result.count);
    },
    enabled: !!thumbVal,
  });

  async function handlePurge() {
    if (!window.confirm(
      `This will permanently remove ${purgePreview?.toLocaleString()} assets ` +
      `with a file date before ${thumbVal} from the library. ` +
      `This cannot be undone. Continue?`
    )) return;
    setIsPurging(true);
    let totalPurged = 0;
    let totalGroupsRemoved = 0;
    let totalGroupsUpdated = 0;
    try {
      for (let batch = 0; ; batch++) {
        if (batch >= MAX_BATCH_LOOPS) throw new Error("Stopped after too many batches; run it again to continue.");
        const result = await call("purge-old-assets", {
          cutoff_date: thumbVal,
        });
        totalPurged += result.assets_purged ?? 0;
        totalGroupsRemoved += result.groups_removed ?? 0;
        totalGroupsUpdated += result.groups_updated ?? 0;
        if (result.done) break;
      }
      toast.success(
        `Purged ${totalPurged.toLocaleString()} assets. ` +
        `Removed ${totalGroupsRemoved} empty groups, ` +
        `updated ${totalGroupsUpdated} groups.`
      );
      queryClient.invalidateQueries({ queryKey: ["style-groups"] });
      queryClient.invalidateQueries({ queryKey: ["purge-preview"] });
      queryClient.invalidateQueries({ queryKey: ["style-group-stats"] });
      queryClient.invalidateQueries({ queryKey: ["ungrouped-asset-count"] });
    } catch (e: any) {
      toast.error(e.message || "Purge failed");
    } finally {
      setIsPurging(false);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <CalendarIcon className="h-4 w-4" /> Date Cutoffs
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Files older than <strong>Scan Min Date</strong> are skipped during ingestion entirely. 
          Files older than <strong>Thumbnail Min Date</strong> are ingested but hidden from the library unless they have a thumbnail.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Scan Min Date (don't ingest files older than this)</Label>
            <Input
              type="date"
              className="font-mono text-xs"
              value={scanVal}
              onChange={(e) => setScanDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Thumbnail Min Date (visibility threshold)</Label>
            <Input
              type="date"
              className="font-mono text-xs"
              value={thumbVal}
              onChange={(e) => setThumbDate(e.target.value)}
            />
            {purgePreview != null && purgePreview > 0 && (
              <p className="text-[11px] text-muted-foreground mt-1">
                {purgePreview.toLocaleString()} assets older than this date are currently in the library
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {dirty && (
            <Button size="sm" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} title={saveMutation.isPending ? "Saving…" : undefined}>
              <Save className="h-3.5 w-3.5 mr-1.5" /> Save Date Cutoffs
            </Button>
          )}
          <Button
            variant="destructive"
            size="sm"
            onClick={handlePurge}
            disabled={isPurging || !thumbVal || !purgePreview}
            title={isPurging ? "Purge in progress…" : !thumbVal ? "Configure a thumbnail storage setting first" : !purgePreview ? "Preview the purge results first" : undefined}
          >
            {isPurging ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
            Purge {purgePreview?.toLocaleString() ?? "…"} assets older than {thumbVal}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Image Output Settings ───────────────────────────────────────────

const IMAGE_OUTPUT_KEYS = {
  IMAGE_OUTPUT: "object",
} as const;

export function ImageOutputSettings() {
  const config = useAdminConfig(IMAGE_OUTPUT_KEYS);
  if (config.status !== "ready") return <ConfigNotReady what="the image output settings" config={config} />;
  return <ImageOutputForm config={config} />;
}

function ImageOutputForm({ config }: { config: ReadyAdminConfig<typeof IMAGE_OUTPUT_KEYS> }) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const currentConfig = (config.value("IMAGE_OUTPUT") ?? {
    thumbnail_height: 400,
    preview_height: 1200,
    jpeg_quality: 85,
  }) as Record<string, number>;

  const [form, setForm] = useState<Record<string, number> | null>(null);
  const values = form ?? currentConfig;
  const dirty = form !== null;

  const update = (key: string, val: number) => {
    setForm({ ...values, [key]: val });
  };

  const saveMutation = useMutation({
    mutationFn: () => call("set-config", { entries: { IMAGE_OUTPUT: values } }),
    onSuccess: () => {
      toast.success("Image output settings saved — agent picks up on next heartbeat");
      setForm(null);
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <Gauge className="h-4 w-4" /> Image Output Settings
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-xs text-muted-foreground">
          Control the output resolution (by height — width scales proportionally) and JPEG compression quality for generated thumbnails and previews.
        </p>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Thumbnail Height</Label>
            <Badge variant="secondary" className="font-mono text-xs">{values.thumbnail_height ?? 400}px</Badge>
          </div>
          <Slider
            value={[values.thumbnail_height ?? 400]}
            onValueChange={(v) => update("thumbnail_height", v[0])}
            min={200}
            max={800}
            step={50}
          />
          <p className="text-[10px] text-muted-foreground">Used for grid view cards. Default: 400px.</p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">Preview Height</Label>
            <Badge variant="secondary" className="font-mono text-xs">{values.preview_height ?? 1200}px</Badge>
          </div>
          <Slider
            value={[values.preview_height ?? 1200]}
            onValueChange={(v) => update("preview_height", v[0])}
            min={600}
            max={2400}
            step={100}
          />
          <p className="text-[10px] text-muted-foreground">Used for detail panel / lightbox. Default: 1200px.</p>
        </div>

        <Separator />

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-xs">JPEG Quality</Label>
            <Badge variant="secondary" className="font-mono text-xs">{values.jpeg_quality ?? 85}%</Badge>
          </div>
          <Slider
            value={[values.jpeg_quality ?? 85]}
            onValueChange={(v) => update("jpeg_quality", v[0])}
            min={50}
            max={100}
            step={5}
          />
          <p className="text-[10px] text-muted-foreground">Higher = better quality, larger files. Default: 85%.</p>
        </div>

        {dirty && (
          <Button size="sm" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} title={saveMutation.isPending ? "Saving…" : undefined}>
            <Save className="h-3.5 w-3.5 mr-1.5" /> Save Image Settings
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

// ── Grouped Tab Exports ──────────────────────────────────────────────

/** NAS & Storage tab: Volume mapping, scan folders, DO Spaces config */
export function NasStorageTab() {
  return (
    <div className="space-y-4">
      <FolderManager />
      <SpacesConfigSettings />
    </div>
  );
}

/** Image Output tab: Thumbnail/preview resolution, JPEG quality */
export function ImageOutputTab() {
  return (
    <div className="space-y-4">
      <ImageOutputSettings />
    </div>
  );
}

// ── Auto-Scan Toggle ────────────────────────────────────────────────

const AUTO_SCAN_KEYS = {
  AUTO_SCAN_CONFIG: "object",
} as const;

export function AutoScanSettings() {
  const config = useAdminConfig(AUTO_SCAN_KEYS);
  if (config.status !== "ready") return <ConfigNotReady what="the auto-scan settings" config={config} />;
  return <AutoScanForm config={config} />;
}

function AutoScanForm({ config }: { config: ReadyAdminConfig<typeof AUTO_SCAN_KEYS> }) {
  const { call } = useAdminApi();
  const queryClient = useQueryClient();

  const currentConfig = (config.value("AUTO_SCAN_CONFIG") ?? { enabled: false, interval_hours: 6 }) as { enabled: boolean; interval_hours: number };

  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [intervalHours, setIntervalHours] = useState<number | null>(null);

  const effectiveEnabled = enabled ?? currentConfig.enabled;
  const effectiveInterval = intervalHours ?? currentConfig.interval_hours;

  const saveMutation = useMutation({
    mutationFn: () => call("set-config", {
      entries: {
        AUTO_SCAN_CONFIG: {
          enabled: effectiveEnabled,
          interval_hours: effectiveInterval,
        },
      },
    }),
    onSuccess: () => {
      toast.success(effectiveEnabled ? "Auto-scan enabled" : "Auto-scan disabled");
      setEnabled(null);
      setIntervalHours(null);
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    },
    onError: (e) => toast.error(e.message),
  });

  // Auto-save on toggle
  const handleToggle = (checked: boolean) => {
    setEnabled(checked);
    // Save immediately on toggle
    call("set-config", {
      entries: {
        AUTO_SCAN_CONFIG: {
          enabled: checked,
          interval_hours: effectiveInterval,
        },
      },
    }).then(() => {
      toast.success(checked ? "Auto-scan enabled — agent will scan automatically" : "Auto-scan disabled — manual scans only");
      setEnabled(null);
      queryClient.invalidateQueries({ queryKey: ["admin-config"] });
    }).catch((e) => toast.error((e as Error).message));
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <RefreshCw className="h-4 w-4" /> Auto-Scan Mode
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <Label className="text-sm font-medium">Automatic Scanning</Label>
            <p className="text-xs text-muted-foreground">
              {effectiveEnabled
                ? `Agent will automatically scan every ${effectiveInterval} hour${effectiveInterval !== 1 ? "s" : ""}`
                : "Scans must be triggered manually from the library toolbar"}
            </p>
          </div>
          <Switch
            checked={effectiveEnabled}
            onCheckedChange={handleToggle}
          />
        </div>

        {effectiveEnabled && (
          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Scan Interval</Label>
              <Badge variant="secondary" className="font-mono text-xs">{effectiveInterval}h</Badge>
            </div>
            <Slider
              value={[effectiveInterval]}
              onValueChange={(v) => setIntervalHours(v[0])}
              min={1}
              max={48}
              step={1}
            />
            <p className="text-[10px] text-muted-foreground">
              How often the agent re-scans all configured folders. Default: 6 hours.
            </p>
            {intervalHours !== null && (
              <Button size="sm" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} title={saveMutation.isPending ? "Saving…" : undefined}>
                <Save className="h-3.5 w-3.5 mr-1.5" /> Save Interval
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Scanning tab: Auto-scan mode, date cutoffs, resource guard, polling config */
export function ScanningTab() {
  return (
    <div className="space-y-4">
      <AutoScanSettings />
      <DateCutoffSettings />
      <ResourceGuardSettings />
      <PollingConfig />
    </div>
  );
}

// ── Update Bridge Agent ─────────────────────────────────────────────
