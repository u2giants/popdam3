/**
 * The comparison of AI tagging models: its runs and the scores given to them.
 */
import { rowOrThrow } from "../db-result.ts";
import { directGeminiBatchAllowedForServerConsumer } from "../direct-batch-model.ts";
import { err, json } from "../http.ts";
import { serviceClient } from "../service-client.ts";

// ── Routes: AI tag bake-off ────────────────────────────────────────

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0) : [];
}

type BakeoffSampleAsset = {
  id: string;
  filename: string | null;
  relative_path: string | null;
  quick_hash?: string | null;
  sku?: string | null;
};

function bakeoffSampleKeys(asset: BakeoffSampleAsset) {
  const keys: string[] = [];
  const filename = (asset.filename ?? "").trim().toLowerCase();
  if (asset.quick_hash) keys.push(`hash:${asset.quick_hash}`);
  if (filename) {
    if (asset.sku) keys.push(`sku-file:${asset.sku.trim().toLowerCase()}:${filename}`);
    keys.push(`filename:${filename}`);
  }
  return keys;
}

function isTechpackPath(asset: BakeoffSampleAsset) {
  return /(^|\/)techpack(\/|$)/i.test(asset.relative_path ?? "");
}

function dedupeBakeoffAssets(assets: BakeoffSampleAsset[], limit: number) {
  const selected: BakeoffSampleAsset[] = [];
  const usedKeys = new Map<string, number>();

  for (const asset of assets) {
    const keys = bakeoffSampleKeys(asset);
    const existingIndex = keys.map((key) => usedKeys.get(key)).find((idx): idx is number => idx !== undefined);
    if (existingIndex === undefined) {
      selected.push(asset);
      const idx = selected.length - 1;
      for (const key of keys) usedKeys.set(key, idx);
    } else if (isTechpackPath(selected[existingIndex]) && !isTechpackPath(asset)) {
      selected[existingIndex] = asset;
    }
    if (selected.length >= limit) break;
  }

  return selected.slice(0, limit);
}

async function fetchBakeoffAssetsByIds(db: ReturnType<typeof serviceClient>, assetIds: string[]) {
  if (assetIds.length === 0) return [];
  const { data, error } = await db
    .from("assets")
    .select("id, filename, relative_path, quick_hash, sku")
    .in("id", assetIds);
  if (error) throw new Error(`Failed to load explicit assets: ${error.message}`);
  const byId = new Map(((data ?? []) as BakeoffSampleAsset[]).map((asset) => [asset.id, asset]));
  return assetIds.map((id) => byId.get(id)).filter((asset): asset is BakeoffSampleAsset => !!asset);
}

function randomInt(maxExclusive: number) {
  return Math.floor(Math.random() * Math.max(1, maxExclusive));
}

async function selectRandomBakeoffAssets(db: ReturnType<typeof serviceClient>, sampleSize: number) {
  const baseQuery = () =>
    db
      .from("assets")
      .select("id, filename, relative_path, quick_hash, sku")
      .eq("is_deleted", false)
      .not("thumbnail_url", "is", null)
      .not("primary_sort_tier", "in", "(5,9)");

  const pageSize = Math.min(1000, Math.max(100, sampleSize * 25));
  const seenIds = new Set<string>();
  const pool: BakeoffSampleAsset[] = [];
  const maxAttempts = 20;

  for (let attempt = 0; attempt < maxAttempts && dedupeBakeoffAssets(pool, sampleSize).length < sampleSize; attempt++) {
    const pivot = crypto.randomUUID();
    const { data, error } = await baseQuery()
      .order("id", { ascending: true })
      .gte("id", pivot)
      .limit(pageSize);
    if (error) throw new Error(`Failed to select random sample assets: ${error.message}`);
    for (const asset of (data ?? []) as BakeoffSampleAsset[]) {
      if (!seenIds.has(asset.id)) {
        seenIds.add(asset.id);
        pool.push(asset);
      }
    }
  }

  if (dedupeBakeoffAssets(pool, sampleSize).length < sampleSize) {
    const { data, error } = await baseQuery()
      .order("id", { ascending: true })
      .limit(pageSize);
    if (error) throw new Error(`Failed to fill random sample assets: ${error.message}`);
    for (const asset of (data ?? []) as BakeoffSampleAsset[]) {
      if (!seenIds.has(asset.id)) {
        seenIds.add(asset.id);
        pool.push(asset);
      }
    }
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  return dedupeBakeoffAssets(pool, sampleSize);
}

export async function handleCreateAiTagBakeoffRun(body: Record<string, unknown>, userId: string) {
  const db = serviceClient();
  const modelIds = stringArray(body.model_ids).slice(0, 5);
  if (modelIds.length !== 5) return err("model_ids must contain exactly 5 models", 400);
  if (modelIds.some((modelId) => !directGeminiBatchAllowedForServerConsumer(modelId, "bakeoff"))) {
    return err("Batch-only models are only supported for production Image Tagging, not bake-offs", 400);
  }

  const requestedSampleSize = typeof body.sample_size === "number" ? Math.floor(body.sample_size) : 30;
  const sampleSize = Math.min(500, Math.max(1, requestedSampleSize));
  const explicitAssetIds = stringArray(body.asset_ids).slice(0, sampleSize);
  let sampleAssets: BakeoffSampleAsset[] = [];

  try {
    sampleAssets = explicitAssetIds.length > 0
      ? dedupeBakeoffAssets(await fetchBakeoffAssetsByIds(db, explicitAssetIds), sampleSize)
      : await selectRandomBakeoffAssets(db, sampleSize);
  } catch (e) {
    return err(e instanceof Error ? e.message : String(e), 500);
  }

  const assetIds = sampleAssets.map((asset) => asset.id);
  if (assetIds.length === 0) return err("No eligible assets with thumbnails found", 400);

  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : `Vision bake-off ${new Date().toISOString().slice(0, 10)}`;

  const { data: run, error: runErr } = await db
    .from("ai_tag_bakeoff_runs")
    .insert({
      name,
      status: "draft",
      model_a: modelIds[0],
      model_b: modelIds[1],
      model_c: modelIds[2],
      model_d: modelIds[3],
      model_e: modelIds[4],
      sample_size: assetIds.length,
      asset_ids: assetIds,
      created_by: userId === "system" ? null : userId,
    })
    .select("*")
    .single();

  if (runErr) return err(`Failed to create bake-off run: ${runErr.message}`, 500);
  return json({ ok: true, run });
}

export async function handleListAiTagBakeoffRuns() {
  const db = serviceClient();
  const { data, error: qErr } = await db
    .from("ai_tag_bakeoff_runs")
    .select("id, name, status, model_a, model_b, model_c, model_d, model_e, sample_size, created_at, updated_at, completed_at")
    .order("created_at", { ascending: false })
    .limit(30);
  if (qErr) return err(`Failed to list bake-off runs: ${qErr.message}`, 500);
  return json({ ok: true, runs: data ?? [] });
}

export async function handleGetAiTagBakeoffRun(body: Record<string, unknown>) {
  const runId = typeof body.run_id === "string" ? body.run_id : null;
  if (!runId) return err("run_id is required", 400);
  const db = serviceClient();

  const run = rowOrThrow(
    await db.from("ai_tag_bakeoff_runs").select("*").eq("id", runId).maybeSingle(),
    "the bake-off run",
  );
  if (!run) return err("Bake-off run not found", 404);

  const staleCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { error: staleErr } = await db
    .from("ai_tag_bakeoff_results")
    .update({
      status: "failed",
      error_message: "Stale running result: no final result was written within 10 minutes",
      updated_at: new Date().toISOString(),
    })
    .eq("run_id", runId)
    .eq("status", "running")
    .lt("updated_at", staleCutoff);
  // The run can still be shown; the next view tries again.
  if (staleErr) console.error("stale bake-off results not closed:", staleErr.code);

  const assetIds = ((run as { asset_ids?: string[] }).asset_ids ?? []) as string[];
  const [{ data: assets, error: assetsErr }, { data: results, error: resultsErr }, { data: reviews, error: reviewsErr }] = await Promise.all([
    assetIds.length > 0
      ? db.from("assets").select("id, filename, relative_path, thumbnail_url, ai_model, ai_tagged_at").in("id", assetIds)
      : Promise.resolve({ data: [], error: null }),
    db.from("ai_tag_bakeoff_results").select("*").eq("run_id", runId),
    db.from("ai_tag_bakeoff_reviews").select("*").eq("run_id", runId),
  ]);
  if (assetsErr) return err(`Failed to load bake-off assets: ${assetsErr.message}`, 500);
  if (resultsErr) return err(`Failed to load bake-off results: ${resultsErr.message}`, 500);
  if (reviewsErr) return err(`Failed to load bake-off reviews: ${reviewsErr.message}`, 500);

  const assetMap = new Map((assets ?? []).map((a: Record<string, unknown>) => [a.id as string, a]));
  const orderedAssets = assetIds.map((id) => assetMap.get(id)).filter(Boolean);

  return json({ ok: true, run, assets: orderedAssets, results: results ?? [], reviews: reviews ?? [] });
}

export async function handleScoreAiTagBakeoffField(body: Record<string, unknown>, userId: string) {
  const runId = typeof body.run_id === "string" ? body.run_id : null;
  const assetId = typeof body.asset_id === "string" ? body.asset_id : null;
  const field = typeof body.field === "string" ? body.field : null;
  const winnerSlot = typeof body.winner_slot === "string" && body.winner_slot ? body.winner_slot : null;
  const notes = typeof body.notes === "string" ? body.notes : null;
  const scores = body.scores && typeof body.scores === "object" ? body.scores : {};
  const winnerSlots = Array.isArray(body.winner_slots)
    ? [...new Set(body.winner_slots.filter((slot): slot is string => typeof slot === "string" && ["a", "b", "c", "d", "e"].includes(slot)))]
    : winnerSlot
    ? [winnerSlot]
    : [];
  if (!runId || !assetId || !field) return err("run_id, asset_id, and field are required", 400);
  if (!["tags", "description", "characters", "property", "overall"].includes(field)) return err("Invalid field", 400);
  if (winnerSlot && !["a", "b", "c", "d", "e"].includes(winnerSlot)) return err("Invalid winner_slot", 400);

  const db = serviceClient();
  const { data, error: upsertErr } = await db
    .from("ai_tag_bakeoff_reviews")
    .upsert({
      run_id: runId,
      asset_id: assetId,
      field,
      winner_slot: winnerSlots[0] ?? null,
      scores: { ...(scores as Record<string, unknown>), winner_slots: winnerSlots },
      notes,
      reviewed_by: userId === "system" ? null : userId,
      reviewed_at: new Date().toISOString(),
    }, { onConflict: "run_id,asset_id,field" })
    .select("*")
    .single();
  if (upsertErr) return err(`Failed to save review: ${upsertErr.message}`, 500);
  return json({ ok: true, review: data });
}
