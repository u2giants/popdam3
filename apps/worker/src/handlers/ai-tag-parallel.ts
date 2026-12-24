/** Explicit, single-run OpenRouter distribution. Existing provider receipts always finish first. */
export interface ParallelTagRun { run_id: string; models: string[]; concurrency: number; max_cursor?: number; force?: boolean; discover?: boolean; untagged_only?: boolean }
export function parallelTagRun(value: unknown, runId: string | undefined, explicitIds: unknown, centralPrimary?: string): ParallelTagRun | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid parallel tagging configuration");
  const v = value as Record<string, unknown>;
  if (v.enabled === false) return null;
  if (v.run_id !== runId) return null;
  if (v.discover !== undefined && typeof v.discover !== "boolean") throw new Error("Invalid parallel tagging discover flag");
  // A whole-library run pages through candidates: its IDs would not fit in the shared operations record.
  const discover = v.discover === true && explicitIds == null;
  if (v.untagged_only === true && !discover) throw new Error("Parallel tagging untagged_only requires discover: true and no explicit asset IDs");
  if (discover && (typeof runId !== "string" || !runId)) throw new Error("Parallel tagging requires a run identity");
  if (!discover && (typeof runId !== "string" || !runId || !Array.isArray(explicitIds) || !explicitIds.length || new Set(explicitIds).size !== explicitIds.length || explicitIds.some(id => typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))) throw new Error("Parallel tagging requires unique explicit asset IDs and a run identity");
  const isValidParallelModel = (m: unknown): m is string =>
    typeof m === "string" && (
      (/^colab-direct\/[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)?$/.test(m)) ||
      (/^[a-z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(m) && !/^(meta-direct|google-direct|scaledown)\//.test(m))
    );
  // Automatic PopSG uses the central vision route, which also supports direct providers.
  if (centralPrimary === undefined && (!Array.isArray(v.models) || v.models.length < 1 || v.models.length > 4 || new Set(v.models).size !== v.models.length || v.models.some(m => !isValidParallelModel(m)))) throw new Error("Parallel tagging requires one to four distinct synchronous OpenRouter or colab-direct models");
  if (!Number.isInteger(v.concurrency) || Number(v.concurrency) < 2 || Number(v.concurrency) > 48) throw new Error("Parallel tagging concurrency must be between two and forty-eight");
  if (discover && v.max_cursor !== undefined) throw new Error("A whole-library run does not take a trial cursor");
  if (v.max_cursor !== undefined && (!Number.isSafeInteger(v.max_cursor) || Number(v.max_cursor) < 0 || Number(v.max_cursor) > (Array.isArray(explicitIds) ? explicitIds.length : 0))) throw new Error("Invalid parallel tagging trial cursor");
  if (v.force !== undefined && typeof v.force !== "boolean") throw new Error("Invalid parallel tagging force flag");
  if (v.untagged_only !== undefined && typeof v.untagged_only !== "boolean") throw new Error("Invalid parallel tagging untagged_only flag");
  if (v.untagged_only === true && v.force === true) throw new Error("Parallel tagging cannot combine force with untagged_only");
  return { run_id: runId as string, models: centralPrimary === undefined ? v.models as string[] : [centralPrimary], concurrency: Number(v.concurrency), ...(v.max_cursor === undefined ? {} : {max_cursor: Number(v.max_cursor)}), ...(v.force ? {force: true} : {}), ...(discover ? {discover: true} : {}), ...(v.untagged_only === true ? {untagged_only: true} : {}) };
}
export function parallelModel(run: ParallelTagRun, assetId: string): string {
  // Assignment survives page-size changes, restart, and failed-asset retries.
  let hash = 0; for (const c of assetId) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  return run.models[hash % run.models.length];
}

/** Put one asset for each model in the trial; preserve every remaining ID once. */
export function parallelTrialOrder(run: ParallelTagRun, ids: string[], trialSize = 12): string[] {
  if (!Number.isSafeInteger(trialSize) || trialSize < run.models.length || ids.length < trialSize) throw new Error("Trial cannot cover every model");
  const chosen = new Set<string>();
  for (const model of run.models) {
    const id = ids.find(id => parallelModel(run, id) === model);
    if (!id) throw new Error("Trial scope has no asset assigned to a selected model");
    chosen.add(id);
  }
  return [...chosen, ...ids.filter(id => !chosen.has(id))];
}
