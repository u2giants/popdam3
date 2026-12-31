/**
 * The PDF text sample: starts it, shows it and resets it.
 */
import { cancel, current, enqueue } from "../agent-requests.ts";
import { rowOrThrow } from "../db-result.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";
import { optionalString } from "../validators.ts";

// ── Route: trigger-pdf-text-sample ──────────────────────────────────

export async function handleTriggerPdfTextSample(body: Record<string, unknown>) {
  const db = serviceClient();

  // If explicit asset_ids are provided, use those directly (bypasses file_type filter —
  // used for targeted analysis of .ai files or other non-PDF assets).
  const explicitIds = Array.isArray(body.asset_ids) ? (body.asset_ids as string[]) : null;
  if (explicitIds && explicitIds.length > 0) {
    const { data: assets, error } = await db
      .from("assets")
      .select("id, relative_path, filename")
      .in("id", explicitIds)
      .eq("is_deleted", false);

    if (error) return err(error.message, 500);
    if (!assets || assets.length === 0) return err("None of the specified asset IDs were found", 404);

    await enqueue(db, "PDF_TEXT_SAMPLE", {
      mode: "targeted",
      assets: assets.map((a) => ({ id: a.id, relative_path: a.relative_path, filename: a.filename })),
    });

    return json({ ok: true, queued: assets.length, mode: "targeted" });
  }

  const mode = body.mode === "full" ? "full" : "sample";

  const query = db
    .from("assets")
    .select("id, relative_path, filename")
    .eq("file_type", "pdf")
    .eq("is_deleted", false);

  if (mode === "sample") query.limit(250); // fetch 250 to shuffle down to 25
  // full mode: no limit (Supabase default 1000; large libraries may need pagination but 1000 is sufficient)

  const { data: assets, error } = await query;

  if (error) return err(error.message, 500);
  if (!assets || assets.length === 0) return err("No active PDF assets found", 404);

  let selected = assets;
  if (mode === "sample") {
    // Fisher-Yates shuffle for uniform random selection
    const shuffled = [...assets];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    selected = shuffled.slice(0, 25);
  }

  await enqueue(db, "PDF_TEXT_SAMPLE", {
    mode,
    assets: selected.map((a) => ({ id: a.id, relative_path: a.relative_path, filename: a.filename })),
  });

  return json({ ok: true, queued: selected.length, mode });
}

// ── Route: get-pdf-text-samples ──────────────────────────────────────

export async function handleGetPdfTextSamples() {
  const db = serviceClient();

  // Parallel: get request status, samples, and agent heartbeats.
  const [sampleRequest, samplesResult, agentsResult, policyResult] = await Promise.all([
    current(db, "PDF_TEXT_SAMPLE"),
    db.from("pdf_text_samples")
      .select("id,asset_id,filename,relative_path,extraction_method,extracted_text,page_count,char_count,extraction_error,sampled_at")
      .order("sampled_at", { ascending: false })
      .limit(5000),
    db.from("agent_registrations")
      .select("id, agent_name, agent_type, last_heartbeat, metadata"),
    db.from("admin_config")
      .select("value")
      .eq("key", "WINDOWS_RENDER_POLICY")
      .maybeSingle(),
  ]);

  let samples = (rowOrThrow(samplesResult, "the PDF samples") ?? []) as Array<Record<string, unknown>>;
  const agents = rowOrThrow(agentsResult, "the agents") ?? [];
  const policyRow = rowOrThrow(policyResult, "WINDOWS_RENDER_POLICY");
  const now = Date.now();
  const OFFLINE_THRESHOLD_MS = 5 * 60 * 1000; // 5 min

  // Build agent status summary
  const agentStatus = agents.map((a) => {
    const lastHb = a.last_heartbeat ? new Date(a.last_heartbeat).getTime() : 0;
    const secAgo = lastHb > 0 ? Math.round((now - lastHb) / 1000) : null;
    const online = lastHb > 0 && (now - lastHb) < OFFLINE_THRESHOLD_MS;
    const meta = (a.metadata as Record<string, unknown>) || {};
    const health = meta.health as Record<string, unknown> | undefined;
    const versionInfo = meta.version_info as Record<string, unknown> | undefined;
    return {
      id: a.id,
      name: a.agent_name,
      type: a.agent_type,
      online,
      last_heartbeat_seconds_ago: secAgo,
      last_heartbeat: a.last_heartbeat,
      healthy: health?.healthy ?? null,
      version: versionInfo?.version ?? null,
    };
  });

  // Determine which agent type should handle PDF samples
  const policy = (policyRow?.value as Record<string, unknown> | null) || null;
  const policyMode = (policy?.mode as string) || "primary";
  const bridgeOnline = agentStatus.some((a) => a.type === "bridge" && a.online);
  const windowsOnline = agentStatus.some((a) => a.type === "windows-render" && a.online);

  let targetAgentType: string;
  if (policyMode === "fallback_only") {
    targetAgentType = "bridge";
  } else if (policy?.require_windows_healthy === true && !windowsOnline) {
    targetAgentType = "bridge";
  } else {
    targetAgentType = "windows-render";
  }

  const targetOnline = targetAgentType === "bridge" ? bridgeOnline : windowsOnline;

  // A request waits until an agent takes it, so nothing is closed here. A reset one is not shown.
  const request = sampleRequest && sampleRequest.status !== "cancelled"
    ? {
      id: sampleRequest.id,
      status: { waiting: "pending", taken: "processing", done: "completed", failed: "error" }[sampleRequest.status],
      mode: sampleRequest.payload.mode,
      requested_at: sampleRequest.created_at,
      claimed_by_agent_id: sampleRequest.taken_by,
      claimed_by_agent_name: agentStatus.find((a) => a.id === sampleRequest.taken_by)?.name ?? null,
      claimed_at: sampleRequest.taken_at,
      progress: sampleRequest.progress,
      error: sampleRequest.error,
      completed_at: sampleRequest.finished_at,
      count: sampleRequest.result?.count ?? null,
    }
    : null;

  // Enrich samples with thumbnail_url from assets, plus sibling replacement thumbnail
  // for sentinel .ai files (their own thumbnail renders the Adobe boilerplate warning,
  // not the artwork — show a sibling PDF/PNG/JPG thumbnail instead).
  const assetIds = samples.map((s) => s.asset_id as string).filter(Boolean);
  if (assetIds.length > 0) {
    try {
      // In groups: the ids travel in the request address, which may not pass 8 KB.
      const groups = Array.from({ length: Math.ceil(assetIds.length / 100) }, (_, i) => assetIds.slice(i * 100, (i + 1) * 100));
      const assetRows = (await Promise.all(groups.map(async (ids) =>
        rowOrThrow(
          await db.from("assets").select("id, thumbnail_url, relative_path, file_type").in("id", ids),
          "the sampled files",
        ) ?? []
      ))).flat();

      const assetMap = new Map(assetRows.map((a) => [
        a.id as string,
        { thumbnail_url: a.thumbnail_url as string | null, relative_path: a.relative_path as string, file_type: a.file_type as string },
      ]));

      // For sentinel .ai files, find sibling PDF/PNG/JPG thumbnails
      const sentinelSamples = (samples as Array<Record<string, unknown>>).filter(
        (s) => (s.extracted_text as string | null)?.includes("saved without PDF Content") && assetMap.get(s.asset_id as string)?.file_type === "ai",
      );
      const sentinelDirs = [
        ...new Set(
          sentinelSamples.map((s) => {
            const rp = assetMap.get(s.asset_id as string)?.relative_path ?? "";
            return rp.replace(/\/[^/]*$/, "");
          }).filter(Boolean),
        ),
      ];

      const siblingMap = new Map<string, { thumbnail_url: string; filename: string }>();
      if (sentinelDirs.length > 0) {
        // Query each directory individually — .or() with multi-word paths breaks
        // the PostgREST parser because spaces in values are not quoted.
        await Promise.all(sentinelDirs.map(async (dir) => {
          const { data: rows, error } = await db
            .from("assets")
            .select("filename, thumbnail_url")
            .in("file_type", ["pdf", "png", "jpg"])
            .eq("is_deleted", false)
            .not("thumbnail_url", "is", null)
            .like("relative_path", `${dir}/%`)
            .limit(20);
          // One unread folder only costs its own replacement picture.
          if (error) console.warn("replacement picture lookup failed:", error.code);
          const siblings = (rows ?? []) as Array<{ filename: string; thumbnail_url: string }>;
          const techPack = siblings.find((r) => /tech.?pack/i.test(r.filename));
          const best = techPack ?? siblings[0] ?? null;
          if (best) siblingMap.set(dir, { thumbnail_url: best.thumbnail_url, filename: best.filename });
        }));
      }

      samples = (samples as Array<Record<string, unknown>>).map((s) => {
        const asset = assetMap.get(s.asset_id as string);
        const isSentinel = (s.extracted_text as string | null)?.includes("saved without PDF Content") && asset?.file_type === "ai";
        const dir = asset?.relative_path.replace(/\/[^/]*$/, "") ?? "";
        const sibling = isSentinel ? (siblingMap.get(dir) ?? null) : null;
        return {
          ...s,
          thumbnail_url: asset?.thumbnail_url ?? null,
          replacement_thumbnail_url: sibling?.thumbnail_url ?? null,
          replacement_filename: sibling?.filename ?? null,
        };
      });
    } catch (e) {
      console.warn("get-pdf-text-samples thumbnail enrichment failed:", e);
    }
  }

  return json({
    ok: true,
    request,
    samples,
    agent_status: agentStatus,
    target_agent_type: targetAgentType,
    target_agent_online: targetOnline,
  });
}

/** Ends the sample request the screen shows. */
export async function handleResetPdfTextSample(body: Record<string, unknown>) {
  const db = serviceClient();
  // The request the screen shows, which may have ended since. Older open tabs do not name it.
  const id = optionalString(body, "request_id") ?? (await current(db, "PDF_TEXT_SAMPLE"))?.id;
  if (id) await cancel(db, id, "Reset by an administrator.");
  return json({ ok: true });
}
