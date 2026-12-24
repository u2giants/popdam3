/**
 * Retiring a live record left behind when its file moved (docs/KNOWN_QUIRKS.md #81).
 * quick_hash is sampled and can collide (#51), so the caller must also have
 * confirmed on the file system that the stale path is gone.
 */

import { artworkMatchTier, contentConflicts } from "./file-identity.ts";

export const RETIRED_STALE_MARKER = "retired-stale-duplicate:";

/**
 * History marker for a record retired because its file is gone from the NAS
 * and no copy was found elsewhere (#1117). Like the stale marker, a file that
 * comes back at the same path revives the record.
 */
export const RETIRED_MISSING_MARKER = "retired-missing-from-nas";

/** True when the last history entry is a retirement that a returning file undoes. */
export function isRevivableRetirement(lastNewRelativePath: string | null | undefined): boolean {
  if (!lastNewRelativePath) return false;
  return lastNewRelativePath.startsWith(RETIRED_STALE_MARKER) || lastNewRelativePath === RETIRED_MISSING_MARKER;
}

/** A successful revival advances last_seen_at in the same write that restores the asset. */
export function revivalSeenAt(
  history: { new_relative_path: string; detected_at: string } | null,
  lastSeenAt: string,
  now: number,
): string | null {
  if (!history || !isRevivableRetirement(history.new_relative_path)) return null;
  const retiredAt = Date.parse(history.detected_at);
  if (Date.parse(lastSeenAt) > retiredAt) return null;
  // Advance past the marker even if the database and edge clocks differ slightly.
  return new Date(Math.max(now, retiredAt + 1)).toISOString();
}

export interface RetirementIdentity {
  id: string;
  filename: string | null;
  quick_hash: string | null;
  file_size: number | null;
  relative_path: string;
  is_deleted: boolean | null;
  /** Foolproof move identity (#1198 item 3); null on records ingested before it landed. */
  nas_volume?: string | null;
  nas_ino?: string | number | null;
  content_sha256?: string | null;
}

/** Returns why the pair must not be retired, or null when it is allowed. */
export function staleRetirementRefusal(
  stale: RetirementIdentity,
  survivor: RetirementIdentity,
  confirmedAbsentPath: string,
): string | null {
  if (stale.id === survivor.id) return "same_record";
  if (stale.is_deleted || survivor.is_deleted) return "not_live";
  if (stale.relative_path !== confirmedAbsentPath) return "path_changed_since_check";
  if (stale.relative_path === survivor.relative_path) return "same_path";
  if (artworkMatchTier(stale, survivor)) return null;
  if (contentConflicts(stale, survivor)) return "content_mismatch";
  if (!stale.quick_hash || stale.quick_hash !== survivor.quick_hash) return "hash_mismatch";
  if (!stale.filename || stale.filename !== survivor.filename) return "filename_mismatch";
  if (!stale.file_size || stale.file_size !== survivor.file_size) return "size_mismatch";
  return null;
}

/**
 * The surviving record that proves a record whose file is gone from the NAS is
 * a move rather than a deletion (#1198). A record is hidden only when this
 * returns a survivor; without one the record keeps its place in the catalog
 * (owner ruling 2026-11-19: artwork deleted from the NAS must not disappear).
 * The identity match is a hint that collides for template-derived files (#51);
 * foolproof move identity is a separate step.
 */
export function provenSurvivingCopy(
  stale: RetirementIdentity,
  survivors: readonly RetirementIdentity[],
  confirmedAbsentPath: string,
): RetirementIdentity | null {
  for (const survivor of survivors) {
    if (staleRetirementRefusal(stale, survivor, confirmedAbsentPath) === null) return survivor;
  }
  return null;
}

const INHERITED_AI_FIELDS = [
  "ai_description",
  "scene_description",
  "cover_description",
  "art_source",
  "design_style",
  "design_ref",
] as const;

export const AI_INHERITANCE_COLUMNS = [...INHERITED_AI_FIELDS, "tags", "status", "ai_tagged_at", "ai_model"];

function isEmpty(value: unknown): boolean {
  return value == null || value === "" || (Array.isArray(value) && value.length === 0);
}

/** Fields the survivor takes from the stale record. A survivor's own value always wins. */
export function inheritedAiFields(
  stale: Record<string, unknown>,
  survivor: Record<string, unknown>,
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  for (const field of [...INHERITED_AI_FIELDS, "tags"]) {
    if (isEmpty(survivor[field]) && !isEmpty(stale[field])) updates[field] = stale[field];
  }
  if (!survivor.ai_tagged_at && stale.ai_tagged_at) {
    updates.ai_tagged_at = stale.ai_tagged_at;
    updates.ai_model = stale.ai_model;
    updates.status = stale.status;
  }
  return updates;
}
