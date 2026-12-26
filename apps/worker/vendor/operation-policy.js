// GENERATED from supabase/functions/_shared/operation-policy.js by scripts/sync-shared-copies.mjs. Do not edit.
/**
 * The one definition of every background job (#2105). To add a job, add its
 * record here and its handler in apps/worker/src/operation-dispatch.ts; the
 * steps are in docs/BULK_JOBS.md. Facts only: the website loads this file too.
 *
 *   name                   shown to people
 *   lane                   jobs in one lane never run together
 *   conflicts              jobs in other lanes it must not run beside; list it on both sides
 *   position               what it saves to continue from:
 *                            count          a number
 *                            row            the id of the last row
 *                            tagging        the tagging form "ai1:<tier>:<id>"
 *                            row-or-folder  a row id, or "consensus:<folder>" in its second part
 *                            stage-and-row  "<stage>:<id>"
 *   batchesPerTurn         ends its turn early; without it the worker's own limit counts
 *   progressResetsRetries  a finished batch clears the automatic retry count
 *
 * Never rename a key: saved jobs and their history use it.
 */

// ── Cross-lane conflict map ─────────────────────────────────────────
// Operations in the SAME lane are already serialized by the lane system.
// `conflicts` enforces additional mutual-exclusion across DIFFERENT lanes.
//
// If op A lists op B, they cannot run at the same time — the later-
// starting op is deferred (queued/auto-resume held) until the other finishes.
// Entries must be symmetric: if A blocks B then B must also block A.
//
// Confirmed incidents:
//   ai-tag-* + propagate-group-tags (2026-04-01, 2026-04-05): both wrote
//   asset_tags / asset_characters / assets concurrently → lock contention →
//   120 s statement timeout.
//
//   The assets UPDATE was fixed with FOR UPDATE SKIP LOCKED (migration
//   20260405000000). However INSERT INTO asset_tags / asset_characters still
//   experiences speculative-insert index locks when both jobs try to insert the
//   same (asset_id, tag) pair simultaneously (one waits for the other to commit
//   before resolving the ON CONFLICT). Across many groups with many siblings
//   these waits accumulate and still breach the 120 s statement_timeout.
//   Until the INSERT paths are also made lock-free these two jobs must not run
//   at the same time.
//
// Remaining risks (data-integrity, not just lock-wait):
//   ai-tag-* + rebuild-style-groups: rebuild clears style_group_id on every
//   asset while ai-tag reads it to scope propagation → tags propagate to the
//   wrong group or are lost entirely.
//
//   reprocess-metadata + ai-tag-*: both write licensor_id, property_id,
//   is_licensed, workflow_status on assets → last-writer-wins data races.
//
//   cleanup-mega-group-tags + ai-tag-*: tagging saves the tags first and
//   ai_tagged_at last; in between, the cleanup takes the new tags for old
//   copies and deletes them, and the file still ends up marked as tagged.
//
//   relink-orphaned-assets + rich-pdf-extract: the PDF job reads the file's
//   group before its AI call and saves it afterwards, so a file linked in
//   between keeps its result without a group.
//
//   rebuild-style-groups + erp-enrichment / reprocess-metadata / backfill-sku-names:
//   the rebuild reads the files' fields and writes the group from them, so it can
//   put an old value back over one the other job just saved.
//
//   erp-enrichment + reprocess-metadata / backfill-sku-names: all three write
//   licensor/property code columns on assets and style_groups → data races.

export const OPERATIONS = {
  "ai-tag-untagged": {
    name: "AI Tag Untagged",
    lane: "ai-tagging",
    position: "tagging",
    listParam: "asset_ids",
    conflicts: [
      "ai-tag-parallel",
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-group-profiles",
      "refresh-group-metadata",
      "cleanup-mega-group-tags",
    ],
  },
  "ai-tag-new": {
    name: "Auto-tag New Files",
    lane: "ai-tagging",
    position: "tagging",
    listParam: "asset_ids",
    conflicts: [
      "ai-tag-parallel",
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-group-profiles",
      "refresh-group-metadata",
      "cleanup-mega-group-tags",
    ],
  },
  "ai-tag-all": {
    name: "Re-tag Everything",
    lane: "ai-tagging",
    position: "tagging",
    listParam: "asset_ids",
    conflicts: [
      "ai-tag-parallel",
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-group-profiles",
      "refresh-group-metadata",
      "cleanup-mega-group-tags",
      "rebuild-image-vectors",
    ],
  },
  "ai-tag-groups": {
    name: "AI Tag Groups",
    lane: "ai-tagging",
    position: "tagging",
    listParam: "asset_ids",
    conflicts: [
      "ai-tag-parallel",
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-group-profiles",
      "refresh-group-metadata",
      "cleanup-mega-group-tags",
    ],
  },
  "ai-tag-parallel": {
    name: "Parallel File Tagging",
    lane: "ai-parallel",
    position: "tagging",
    listParam: "asset_ids",
    conflicts: [
      "ai-tag-popsg",
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-group-profiles",
      "refresh-group-metadata",
      "cleanup-mega-group-tags",
    ],
  },
  "ai-tag-group-profiles": {
    name: "Profile Style Groups",
    lane: "ai-tagging",
    position: "row",
    listParam: "group_ids",
    conflicts: [
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "ai-tag-parallel",
      "ai-tag-bakeoff",
      "refresh-group-metadata",
    ],
  },
  "ai-tag-bakeoff": {
    name: "AI Tag Bake-Off",
    lane: "ai-tagging",
    position: "count",
    // One saved benchmark page (up to two files, five models), so slow benchmarks cannot dominate tagging.
    batchesPerTurn: 1,
    conflicts: [
      "rebuild-style-groups",
      "reprocess-metadata",
      "propagate-group-tags",
      "ai-tag-group-profiles",
      "refresh-group-metadata",
    ],
  },
  "rebuild-style-groups": {
    name: "Rebuild Style Groups",
    lane: "style-groups",
    position: "count",
    conflicts: [
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "ai-tag-parallel",
      "ai-tag-bakeoff",
      "rich-pdf-extract",
      "ai-tag-group-profiles",
      "reprocess-metadata",
      "backfill-sku-names",
      "erp-enrichment",
    ],
  },
  "reconcile-style-group-stats": {
    name: "Reconcile Stats",
    lane: "style-groups",
    position: "stage-and-row",
  },
  "reprocess-metadata": {
    name: "Reprocess Metadata",
    lane: "metadata",
    // A run that only fills gaps saves a row id; a full pass saves a count.
    position: "row-or-count",
    conflicts: [
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "ai-tag-parallel",
      "ai-tag-bakeoff",
      "erp-enrichment",
      "ai-tag-group-profiles",
      "rebuild-style-groups",
    ],
  },
  "backfill-sku-names": {
    name: "Backfill SKU Names",
    lane: "metadata",
    position: "row",
    conflicts: ["erp-enrichment", "rebuild-style-groups"],
  },
  "erp-enrichment": {
    name: "ERP Enrichment",
    lane: "erp",
    position: "row-or-count",
    conflicts: ["reprocess-metadata", "backfill-sku-names", "rebuild-style-groups"],
  },
  "erp-classify": {
    name: "ERP Classify",
    lane: "erp",
    position: "row-or-count",
    // A long drain meets occasional timeouts; only attempts with no batch finished in between mean it is stuck (#706).
    progressResetsRetries: true,
  },
  "shorten-item-descriptions": {
    name: "Shorten Item Descriptions",
    lane: "item-descriptions",
    position: "row",
  },
  "propagate-group-tags": {
    name: "Propagate Group Tags (deprecated)",
    lane: "style-groups",
    position: "row",
    conflicts: [
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "ai-tag-parallel",
      "ai-tag-bakeoff",
      "ai-tag-group-profiles",
    ],
  },
  "refresh-group-metadata": {
    name: "Refresh Group Metadata",
    lane: "style-groups",
    position: "row",
    conflicts: [
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "ai-tag-parallel",
      "ai-tag-bakeoff",
      "ai-tag-group-profiles",
    ],
  },
  "cleanup-mega-group-tags": {
    name: "Clean Mega-Group Tags",
    lane: "style-groups",
    position: "row",
    // It deletes tags and picks them when it runs, so a later resume could delete tags added in between.
    resume: "never",
    conflicts: [
      "ai-tag-untagged",
      "ai-tag-new",
      "ai-tag-all",
      "ai-tag-groups",
      "ai-tag-parallel",
    ],
  },
  "relink-orphaned-assets": {
    name: "Relink Orphaned Assets",
    lane: "style-groups",
    position: "row",
    conflicts: ["rich-pdf-extract"],
  },
  "rich-pdf-extract": {
    name: "Rich PDF Extract",
    lane: "rich-pdf",
    position: "count",
    conflicts: ["rebuild-style-groups", "relink-orphaned-assets"],
  },
  "embed-dam-search": {
    name: "Embed DAM Search",
    lane: "search-index",
    position: "count",
  },
  "sg-embed-search": {
    name: "Embed PopSG Search",
    lane: "search-index",
    position: "count",
    // A long drain meets occasional timeouts; only attempts with no batch finished in between mean it is stuck (#706).
    progressResetsRetries: true,
  },
  "tag-popsg-files": {
    name: "Tag PopSG Files",
    lane: "popsg-tags",
    position: "row-or-folder",
  },
  // Both tagging runs share one worker loop and one model route: PopSG waits
  // for the whole-library PopDAM run instead of halving its speed.
  "ai-tag-popsg": {
    name: "AI-Tag PopSG Files",
    lane: "popsg-ai-tagging",
    position: "row",
    // A page takes about 3 minutes; a full turn would hold up the upkeep between turns for about 2.5 hours.
    batchesPerTurn: 5,
    conflicts: ["ai-tag-parallel"],
  },
  // Mass-enqueues image-embed index jobs while ai-tag-all churns assets and
  // thumbnails, so the two stay apart (plan Step 4b, L-6).
  "rebuild-image-vectors": {
    name: "Rebuild Image Vectors",
    lane: "embed",
    position: "row",
    conflicts: ["ai-tag-all"],
  },
};

const pick = (fact) =>
  Object.fromEntries(
    Object.entries(OPERATIONS).filter(([, job]) => job[fact] !== undefined).map(([key, job]) => [key, job[fact]]),
  );

export const OP_NAMES = pick("name");
export const OP_LANES = pick("lane");
export const OP_CONFLICTS = pick("conflicts");

export function getOperationLane(opKey) {
  return OP_LANES[opKey] ?? opKey; // fallback: each unknown op is its own lane
}

/** Returns the ops that `opKey` cannot run alongside (empty array if none). */
export function conflictsFor(opKey) {
  return OP_CONFLICTS[opKey.startsWith("ai-tag-single-") ? "ai-tag-all" : opKey] ?? [];
}

const ROW_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const SAVED_TEXT = {
  row: new RegExp(`^${ROW_ID}$`, "i"),
  tagging: new RegExp(`^ai1:\\d{1,15}:${ROW_ID}$`, "i"),
  "row-or-count": new RegExp(`^${ROW_ID}$`, "i"),
  "row-or-folder": new RegExp(`^(${ROW_ID}|consensus:[A-Za-z0-9_-]+)$`, "i"),
  "stage-and-row": new RegExp(`^(counts:${ROW_ID}|primaries:(${ROW_ID}|null))$`, "i"),
};

/**
 * Whether a run can continue from its saved position; otherwise it starts over.
 * A job that saves row ids saves a number only while working through a list it was given (listParam).
 * 0 is the start; a job without a record is a single-file tagging run.
 */
export function canResumeFrom(opKey, position, params) {
  const job = Object.hasOwn(OPERATIONS, opKey) ? OPERATIONS[opKey] : undefined;
  if (typeof position === "number") {
    if (!Number.isFinite(position) || position < 0) return false;
    if (position === 0 || !job || job.position === "count" || job.position === "row-or-count") return true;
    const givenList = job.listParam && params?.[job.listParam];
    return Array.isArray(givenList) && givenList.length > 0;
  }
  if (typeof position !== "string" || !job || job.resume === "never") return false;
  return SAVED_TEXT[job.position]?.test(position) ?? false;
}
