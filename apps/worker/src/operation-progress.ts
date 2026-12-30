import type { BatchResult, OpState } from "./types.js";

// ── Progress accumulator — mirrors buildProgress() in bulk-job-runner ────────

function isRebuildRowCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function qualifyRebuildRowCounts(batch: BatchResult, op: OpState): BatchResult {
  if (!batch.ok || batch.stage !== "rebuild_assets") return batch;
  // The legacy handler estimates selected rows from its configured batch size.
  // Only the scheduled watermark contract returns actual selected candidates;
  // these counts do not describe physical database reads.
  const exact = op.params?.watermark_protocol === 1
    && isRebuildRowCount(batch.rows_examined)
    && isRebuildRowCount(batch.assets_assigned)
    && isRebuildRowCount(batch.assets_ungrouped)
    && Number.isSafeInteger(batch.assets_assigned + batch.assets_ungrouped)
    && batch.assets_assigned + batch.assets_ungrouped <= batch.rows_examined;
  return { ...batch, rebuild_counts_exact: exact };
}

/**
 * Stamps cumulative processed count (`seen`) and this batch's item count
 * (`batch_size`) on structured failure samples so Tier 1 kill-switch burst
 * detection computes the exact processed denominator across small batches.
 */
function stampFailureSamples(samples: unknown, seen: number, batchSize: number): unknown[] {
  if (!Array.isArray(samples)) return [];
  return samples.map((sample) =>
    sample && typeof sample === "object"
      ? { ...(sample as Record<string, unknown>), seen, batch_size: batchSize }
      : sample,
  );
}

type Fields = Record<string, unknown>;
/** How one stored field combines the saved value with a finished batch. */
type Rule = (prev: Fields, batch: Fields, field: string) => unknown;

/** Anything missing, null or zero counts as 0. */
const num = (value: unknown): number => (value as number) || 0;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const sum = (source: Fields, fields: readonly string[]): number =>
  fields.map((field) => num(source[field])).reduce((total, value) => total + value);

const add: Rule = (prev, batch, field) => num(prev[field]) + num(batch[field]);
/** As `add`, where the handler reports the count under another name. */
const addFrom = (batchField: string): Rule => (prev, batch, field) => num(prev[field]) + num(batch[batchField]);
const largest: Rule = (prev, batch, field) => Math.max(num(prev[field]), num(batch[field]));
/** Prefer the previously set total; fall back to the batch's count (set by the handler when the total is unknown). */
const firstTotal: Rule = (prev, batch) => num(prev.total) || num(batch.total_count);
/** The saved value; the batch never changes it. */
const saved: Rule = (prev, _batch, field) => prev[field] || 0;
/** The batch's value, unless it is missing or zero. */
const latestNonZero: Rule = (prev, batch, field) => num(batch[field]) || num(prev[field]);
/** The batch's value, zero included. */
const latest: Rule = (prev, batch, field) => batch[field] ?? prev[field] ?? 0;
/** As `latest`, but stays unset until a batch supplies it. */
const latestIfAny: Rule = (prev, batch, field) => batch[field] ?? prev[field];
/** As `add`, but unknown (null) once any part of the sum is unknown. `whole` is the count it is a part of. */
const addIfKnown = (whole: string, batchWhole: string): Rule => (prev, batch, field) => {
  const unknown = (source: Fields, of: string) => num(source[of]) > 0 && typeof source[field] !== "number";
  return unknown(prev, whole) || unknown(batch, batchWhole) ? null : num(prev[field]) + num(batch[field]);
};
const lastSamples = (limit: number): Rule => (prev, batch, field) =>
  [...list(prev[field]), ...list(batch[field])].slice(-limit);
/**
 * As `lastSamples`, for the failure samples the kill switch reads. Each failure
 * remembers both the cumulative processed total (`seen`) and its batch size
 * (`batch_size`), so the switch computes the exact window processed count even
 * across small batches or zero-failure gaps. `counted` names the outcomes that
 * make up a processed item for this job.
 */
const lastFailures = (limit: number, ...counted: string[]): Rule => (prev, batch, field) => {
  const batchSize = sum(batch, counted);
  const seen = sum(prev, counted) + batchSize;
  return [...list(prev[field]), ...stampFailureSamples(batch[field], seen, batchSize)].slice(-limit);
};

const TAGGING: Record<string, Rule> = {
  tagged: add,
  skipped: add,
  failed: add,
  visual_analysis_unavailable: add,
  image_unusable: add,
  total: firstTotal,
  failure_samples: lastFailures(200, "tagged", "skipped", "failed"),
  skip_samples: lastSamples(200),
};

// Terminology deliberately changed from "assets propagated" to "groups
// refreshed": nothing is copied between files any more.
const GROUP_REFRESH: Record<string, Rule> = {
  refreshed: add,
  unchanged: add,
  failed: add,
  total: saved,
  failure_samples: lastFailures(200, "refreshed", "unchanged", "failed"),
};

const REBUILD: Record<string, Rule> = {
  groups: addFrom("groups_created"),
  // `groups` counts created and refreshed together; this is the created part.
  groups_added: addIfKnown("groups", "groups_created"),
  assigned: addFrom("assets_assigned"),
  cleared: addFrom("cleared_assets"),
  groups_deleted: add,
  total_groups_before_delete: largest,
  total_processed: largest,
  total_assets: largest,
  // The rebuild handler reports these as running totals.
  counts_processed: largest,
  primaries_processed: largest,
  finalize_total_groups: largest,
};

/** Jobs whose whole progress record is described by one rule per field, in stored order. */
const PROGRESS_RULES: Record<string, Record<string, Rule>> = {
  "ai-tag-untagged": TAGGING,
  "ai-tag-new": TAGGING,
  "ai-tag-all": TAGGING,
  "ai-tag-groups": TAGGING,
  "ai-tag-group-profiles": {
    profiled: add,
    skipped: add,
    failed: add,
    visual_analysis_unavailable: add,
    image_unusable: add,
    total: firstTotal,
    failure_samples: lastFailures(200, "profiled", "skipped", "failed"),
  },
  "ai-tag-bakeoff": {
    evaluated: add,
    failed: add,
    total: firstTotal,
    failure_samples: lastFailures(100, "evaluated", "failed"),
  },
  "reconcile-style-group-stats": {
    // Each page reports its own number, only under the stage it belongs to.
    counts_processed: add,
    primaries_processed: add,
    total_groups: largest,
    stage: (prev, batch) => batch.sub || prev.stage,
  },
  "erp-enrichment": {
    updated: add,
    total: largest,
    assets_updated: add,
    groups_updated: add,
    // #630: the handler reports the page size that actually worked so a
    // later tick starts there instead of re-burning a timeout at 100.
    retry_page_size: latestIfAny,
  },
  "shorten-item-descriptions": {
    shortened: add,
    failed: add,
    scanned: add,
    failure_samples: lastFailures(100, "shortened", "failed"),
  },
  "erp-classify": { classified: add, failed: add, skipped_unclassifiable: add, total: add },
  "cleanup-mega-group-tags": { groups_processed: add, tags_deleted: add, characters_deleted: add, metadata_cleared: add },
  "relink-orphaned-assets": { relinked: add, errors: add },
  // Named as the Settings screen reads them.
  "reprocess-metadata": {
    assets_checked: addFrom("checked"),
    updated: add,
    unresolved_licensor: add,
    unresolved_property: add,
    // Only the first page of a full pass reports the total.
    grand_total: (prev, batch) => num(prev.grand_total) || num(batch.total_count),
  },
  "backfill-sku-names": { assets_checked: add, assets_updated: add, groups_updated: add },
  "tag-popsg-files": {
    processed: add,
    tags_written: add,
    failed: add,
    licensor_present: add,
    licensor_unmatched: add,
    property_present: add,
    property_unmatched: add,
    consensus_folders: add,
    consensus_relationships: add,
    failure_samples: lastFailures(100, "processed", "failed"),
  },
  "embed-dam-search": {
    claimed: add,
    embedded: add,
    failed: add,
    stale: add,
    total_documents: latestNonZero,
    embedded_documents: latestNonZero,
    pending_documents: latest,
    exhausted_documents: latest,
  },
  "rebuild-image-vectors": {
    stale_found: add,
    enqueued: add,
    failed: add,
    // handleImageEmbedBackfill emits plain string samples ("<assetId>: <error>")
    // rather than structured { error } objects, so Tier 1 burst gating never
    // matches them (and full-page enqueue failure already sets ok: false).
    failure_samples: lastSamples(100),
    // Last-write-wins snapshot from the handler's final (exhausted) batch.
    image_embed_status: latestIfAny,
  },
};

function applyRules(rules: Record<string, Rule>, prev: Fields, batch: Fields): Fields {
  return Object.fromEntries(Object.entries(rules).map(([field, rule]) => [field, rule(prev, batch, field)]));
}

/** Once the parallel run starts its second pass over missed files, the mark stays. */
function parallelCatchUp(prev: Fields, batch: BatchResult): Fields {
  return batch.catch_up_started || prev.catch_up_started ? { catch_up_started: true } : {};
}

/** When this PopSG pass last tagged anything; a pass that restarts at 0 clears it. */
function popsgPassMark(prev: Fields, batch: BatchResult): Fields {
  return { pass_last_tagged_at: batch.nextOffset === 0 ? 0 : Number(batch.tagged) > 0 ? Date.now() : prev.pass_last_tagged_at ?? 0 };
}

/**
 * Failures of this PopSG pass that may be tried again, and the last pass over the
 * whole library (#2199). Each is stored only once a batch has reported it.
 */
function popsgPassReport(prev: Fields, batch: BatchResult): Fields {
  const fullPass = batch.full_pass ?? prev.full_pass;
  const counted = batch.retryable_failures !== undefined || prev.pass_retryable_failures !== undefined;
  return {
    ...(counted ? { pass_retryable_failures: batch.nextOffset === 0 ? 0 : num(prev.pass_retryable_failures) + num(batch.retryable_failures) } : {}),
    ...(fullPass ? { full_pass: fullPass } : {}),
  };
}

/** Rows checked and changed by a rebuild, or "unknown" as soon as any part of the sum is not exact. */
function exactRebuildCounts(prev: Fields, batch: BatchResult): Fields {
  if (!batch.ok || batch.stage !== "rebuild_assets") {
    return { rows_examined: prev.rows_examined, rows_written: prev.rows_written, rebuild_counts_exact: prev.rebuild_counts_exact };
  }
  const unknown = { rows_examined: null, rows_written: null, rebuild_counts_exact: false };
  const freshPrefix = prev.rebuild_counts_exact === undefined
    && prev.rows_examined === undefined && prev.rows_written === undefined
    && (prev.total_processed === undefined || prev.total_processed === 0);
  const exactPrefix = prev.rebuild_counts_exact === true
    && isRebuildRowCount(prev.rows_examined) && isRebuildRowCount(prev.rows_written);
  const selected = batch.rows_examined;
  const assigned = batch.assets_assigned;
  const ungrouped = batch.assets_ungrouped;
  // A resumed legacy prefix cannot be reconstructed from total_processed.
  if (batch.rebuild_counts_exact !== true || !(freshPrefix || exactPrefix)
    || !isRebuildRowCount(selected) || !isRebuildRowCount(assigned) || !isRebuildRowCount(ungrouped)) return unknown;
  const examined = (freshPrefix ? 0 : Number(prev.rows_examined)) + selected;
  const written = (freshPrefix ? 0 : Number(prev.rows_written)) + assigned + ungrouped;
  // The handler commits its cursor/total before this separate progress
  // write. A crash between them must not label an incomplete sum exact.
  const reconciled = isRebuildRowCount(batch.total_processed) && batch.total_processed === examined;
  return reconciled && Number.isSafeInteger(examined) && Number.isSafeInteger(written)
    ? { rows_examined: examined, rows_written: written, rebuild_counts_exact: true }
    : unknown;
}

function mergeRebuildProgress(prev: Fields, batch: BatchResult): Fields {
  return {
    ...exactRebuildCounts(prev, batch),
    // A failed batch adds nothing, but still reports the stage it reached.
    ...applyRules(REBUILD, prev, batch.ok ? batch : {}),
    stage: batch.stage || prev.stage,
    substage: batch.sub || batch.substage || prev.substage,
  };
}

/** The yield flag is an instruction to the loop, never progress; the waiting count is only ever current. */
function mergeRichPdfProgress(prev: Fields, batch: BatchResult): Fields {
  const { yield_tick: _previousYield, ...previousProgress } = prev;
  const { yield_tick: _currentYield, ...batchProgress } = batch;
  return { ...previousProgress, ...batchProgress, batch_waiting: batch.batch_waiting ?? 0 };
}

export function mergeProgress(opKey: string, prev: Record<string, unknown>, batch: BatchResult): Record<string, unknown> {
  // Normalize dynamic keys for matching
  const key = opKey.startsWith("ai-tag-single-") ? "ai-tag-all" : opKey;
  switch (key) {
    case "ai-tag-parallel":
      return { ...parallelCatchUp(prev, batch), ...applyRules(TAGGING, prev, batch) };
    case "ai-tag-popsg":
      return { ...popsgPassMark(prev, batch), ...applyRules(TAGGING, prev, batch), ...popsgPassReport(prev, batch) };
    case "rebuild-style-groups":
      return mergeRebuildProgress(prev, batch);
    case "propagate-group-tags":
    case "refresh-group-metadata":
      return {
        ...applyRules(GROUP_REFRESH, prev, batch),
        ...(batch.deprecated ? { deprecated: true, deprecation_notice: batch.deprecation_notice } : {}),
      };
    case "rich-pdf-extract":
      return mergeRichPdfProgress(prev, batch);
    default:
      return Object.hasOwn(PROGRESS_RULES, key) ? applyRules(PROGRESS_RULES[key], prev, batch) : { ...prev, ...batch };
  }
}

export function buildResultMessage(opKey: string, progress: Record<string, unknown>): string {
  const normalizedKey = opKey.startsWith("ai-tag-single-") ? "ai-tag-all" : opKey;
  switch (normalizedKey) {
    case "ai-tag-untagged":
    case "ai-tag-new":
    case "ai-tag-all":
    case "ai-tag-groups":
    case "ai-tag-parallel":
    case "ai-tag-popsg":
      return `Tagged ${progress.tagged}. ${(Number(progress.visual_analysis_unavailable) || 0) + (Number(progress.image_unusable) || 0)} visual analyses unavailable. ${progress.skipped || 0} skipped. ${progress.failed || 0} failed${progress.image_unusable ? ` (${progress.image_unusable} with unusable images)` : ""}.`;
    case "ai-tag-group-profiles":
      return `Profiled ${progress.profiled || 0} style groups. ${(Number(progress.visual_analysis_unavailable) || 0) + (Number(progress.image_unusable) || 0)} without usable representative images. ${progress.failed || 0} failed${progress.image_unusable ? ` (${progress.image_unusable} with unusable images)` : ""}.`;
    case "ai-tag-bakeoff":
      return `Evaluated ${progress.evaluated || 0} model responses. ${progress.failed || 0} failed.`;
    case "rebuild-style-groups": {
      const counts = progress.rebuild_counts_exact === true
        && isRebuildRowCount(progress.rows_examined) && isRebuildRowCount(progress.rows_written)
        ? `${progress.rows_examined} assets checked, ${progress.rows_written} assignments changed`
        : "Asset check/change counts unavailable for this run";
      const groups = typeof progress.groups_added === "number"
        ? `Created ${progress.groups_added} style groups, refreshed existing ones ${num(progress.groups) - progress.groups_added} times`
        : `Created or refreshed ${num(progress.groups)} style groups`;
      return `${groups}, assigned ${progress.assigned} assets. ${counts}`;
    }
    case "reconcile-style-group-stats":
      return `Reconciled counts for ${progress.counts_processed || 0} groups, primaries for ${progress.primaries_processed || 0} groups`;
    case "erp-enrichment":
      return `Enriched ${progress.assets_updated || 0} assets, ${progress.groups_updated || 0} groups`;
    case "shorten-item-descriptions":
      return `Shortened ${progress.shortened || 0} item descriptions. ${progress.failed || 0} failed.`;
    case "erp-classify":
      return `AI-classified ${progress.classified || 0} items (${progress.skipped_unclassifiable || 0} unclassifiable)`;
    case "propagate-group-tags":
    case "refresh-group-metadata":
      return `Refreshed ${progress.refreshed || 0} style groups (${progress.unchanged || 0} already current, ${progress.failed || 0} failed)`;
    case "cleanup-mega-group-tags":
      return `Cleaned ${progress.groups_processed || 0} mega-groups: ${progress.tags_deleted || 0} tags deleted, ${progress.characters_deleted || 0} characters removed, ${progress.metadata_cleared || 0} assets metadata cleared`;
    case "relink-orphaned-assets":
      return `Relinked ${progress.relinked || 0} orphaned assets${progress.errors ? `, ${progress.errors} errors` : ""}`;
    case "reprocess-metadata":
      return `Checked ${progress.assets_checked || 0} files, updated ${progress.updated || 0}. ${progress.unresolved_licensor || 0} without a known Licensor, ${progress.unresolved_property || 0} without a known Property.`;
    case "backfill-sku-names":
      return `Checked ${progress.assets_checked || 0} files. Filled in names on ${progress.assets_updated || 0} files and ${progress.groups_updated || 0} style groups.`;
    case "tag-popsg-files":
      return `Tagged ${progress.processed || 0} PopSG files with ${progress.tags_written || 0} direct relationships and ${progress.consensus_relationships || 0} folder-consensus relationships. ${progress.failed || 0} failed.`;
    case "embed-dam-search":
      return `Embedded ${progress.embedded || 0} search documents. ${progress.pending_documents || 0} pending, ${progress.exhausted_documents || 0} terminal.`;
    default:
      return "Operation completed";
  }
}

// ── Failure kill switch ───────────────────────────────────────────────────────

// Tier 1: if the last N failures are all the same error, stop immediately.
// Catches systematic breakage (missing column, bad API key) without waiting
// for a large sample. Does not require failures to be consecutive — skips
// and successes in between don't reset it.
const KILL_SAME_ERROR_COUNT = 20;
// ...but only when those failures are a burst: at least this share of the items
// processed across them failed. Rare per-item failures spread over many successes never stop a run.
const KILL_SAME_ERROR_MIN_SHARE = 0.5;

// Tier 2: if the overall failure rate exceeds this threshold once a minimum
// number of assets have been processed, stop. Catches high-rate mixed errors
// that tier 1 misses (e.g. several different timeout messages).
const KILL_RATE_THRESHOLD = 0.80;   // 80% failure rate
const KILL_RATE_MIN_SAMPLE = 50;    // need at least this many processed first

/**
 * Returns a human-readable reason string if the kill switch should fire,
 * otherwise null. Two independent tiers — either can trigger.
 * Only considers failures that occurred on or after startedAt (current run).
 */
export function detectFailureKillSwitch(progress: Record<string, unknown>, startedAt?: string): string | null {
  const allSamples = progress.failure_samples as Array<{ at?: string; error?: string; reason_category?: string; seen?: number; batch_size?: number }> | undefined;
  const startMs = startedAt ? new Date(startedAt).getTime() : 0;

  // Only consider failures from the current run (filter by started_at). Items
  // whose image is unusable are per-item data problems, not systematic
  // breakage: they are recorded and skipped past, never a reason to stop.
  const runSamples = allSamples?.filter(
    (s): s is { at?: string; error?: string; reason_category?: string; seen?: number; batch_size?: number } =>
      Boolean(s) && typeof s === "object" && (!s.at || new Date(s.at).getTime() >= startMs),
  );
  const samples = runSamples?.filter((s) => s.reason_category !== "image_unusable");

  const failed  = Math.max(0, ((progress.failed as number) || 0) - ((progress.image_unusable as number) || 0));
  const tagged  = (progress.tagged  as number) || 0;
  const skipped = (progress.skipped as number) || 0;
  const total   = tagged + skipped + failed;

  // Tier 1: last N failures share the same error (non-consecutive — just the last N in the sample list)
  if (samples && samples.length >= KILL_SAME_ERROR_COUNT) {
    const recent = samples.slice(-KILL_SAME_ERROR_COUNT);
    const normalize = (e?: string) => (e ?? "").slice(0, 120).trim();
    const first = normalize(recent[0].error);
    // Require every sample in the 20-failure window to carry a finite `seen`
    // count before firing Tier 1. Skipping the burst gate on legacy/hybrid
    // windows (where pre-deploy samples lack `seen`) avoids false positives
    // when scattered pre-deploy failures precede a single post-deploy error;
    // Tier 2 still guards overall failure rate, and Tier 1 resumes as soon
    // as 20 stamped failures accumulate.
    const allStamped = recent.every((s) => typeof s.seen === "number" && Number.isFinite(s.seen));
    if (first && allStamped && recent.every((s) => normalize(s.error) === first)) {
      const firstSeen = recent[0].seen as number;
      const lastSeen = recent[recent.length - 1].seen as number;
      const firstBatchSize = recent[0].batch_size;
      // `seen` is the running total at the end of the failure's batch, and
      // `batch_size` is the item count of that batch. Using `firstSeen - firstBatchSize`
      // starts the window at the exact beginning of `recent[0]`'s batch even when
      // earlier batches had zero failures (or were truncated from the sample buffer).
      // If `recent[0]` is a pre-`batch_size` sample with `seen` only, fall back to
      // the highest earlier `seen` in this run (or 0).
      let windowStart: number;
      if (typeof firstBatchSize === "number" && Number.isFinite(firstBatchSize) && firstBatchSize >= 0) {
        windowStart = Math.max(0, firstSeen - firstBatchSize);
      } else {
        const older = (runSamples ?? [])
          .map((s) => s.seen)
          .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v < firstSeen);
        windowStart = older.length ? Math.max(...older) : 0;
      }
      const processed = Math.max(KILL_SAME_ERROR_COUNT, lastSeen - windowStart);
      if (KILL_SAME_ERROR_COUNT / processed >= KILL_SAME_ERROR_MIN_SHARE) {
        return `Last ${KILL_SAME_ERROR_COUNT} failures share the same error: "${first.slice(0, 200)}"`;
      }
    }
  }

  // Tier 2: overall failure rate too high across a meaningful sample
  if (total >= KILL_RATE_MIN_SAMPLE && failed / total >= KILL_RATE_THRESHOLD) {
    return `Failure rate ${Math.round((failed / total) * 100)}% (${failed} failed out of ${total} processed)`;
  }

  return null;
}
