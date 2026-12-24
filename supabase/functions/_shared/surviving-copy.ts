/**
 * Proof lookup for the missing-file step (#1198): the live record at another
 * path that holds the same file — or the same artwork — as a record whose own
 * file is gone from the NAS.
 *
 * Matching is tiered (item 3, owner ruling 2026-11-19): (nas_volume, nas_ino)
 * first, then content_sha256 (name-free — a renamed copy still holds the
 * artwork), then the colliding (filename, size, quick_hash) hint (KNOWN_QUIRKS
 * #51) as the last resort for records ingested before the identity columns.
 * A record is hidden only when this returns a survivor; without one the record
 * keeps its place and is marked "no longer on the NAS".
 *
 * Used by agent-api's retire-missing-assets (hide only with proof) and
 * admin-api's restore-missing-assets (restore only without proof).
 */
import type { ServiceClient } from "./service-client.ts";
import { type RetirementIdentity, staleRetirementRefusal } from "./stale-asset-retirement.ts";

export const IDENTITY_COLUMNS = "id, filename, quick_hash, file_size, relative_path, is_deleted, nas_volume, nas_ino, content_sha256";

/** Look up each identity separately so filenames and volume names remain literal filters. */
export async function findArtworkCopies(
  db: ServiceClient,
  subject: RetirementIdentity,
  limit: number,
  proof?: { absentIds: readonly string[]; otherMissing?: ReadonlySet<string> },
): Promise<RetirementIdentity[]> {
  const tiers: Array<Array<[string, string | number]>> = [];
  if (subject.nas_volume && subject.nas_ino != null) {
    tiers.push([["nas_volume", subject.nas_volume], ["nas_ino", subject.nas_ino]]);
  }
  if (subject.content_sha256) tiers.push([["content_sha256", subject.content_sha256]]);
  if (subject.filename && subject.file_size && subject.quick_hash) {
    tiers.push([["filename", subject.filename], ["file_size", subject.file_size], ["quick_hash", subject.quick_hash]]);
  }

  const copies = new Map<string, RetirementIdentity>();
  // Restore also probes retired subjects. Only the candidate must be live during lookup.
  const probe = { ...subject, is_deleted: false };
  for (const filters of tiers) {
    let query = db.from("assets").select(IDENTITY_COLUMNS)
      .eq("is_deleted", false).neq("id", subject.id).neq("relative_path", subject.relative_path);
    // As proof, a copy whose own file is gone counts for nothing. Filter in the
    // query so such copies cannot crowd a real survivor out of the limit.
    if (proof) {
      query = query.is("file_missing_at", null);
      if (proof.absentIds.length) query = query.not("id", "in", `(${proof.absentIds.join(",")})`);
    }
    for (const [column, value] of filters) query = query.eq(column, value);
    // Keep scan-wide IDs out of the URL. Fetch enough candidates to look past missing copies.
    const { data, error } = await query.limit(Math.max(5, limit + (proof?.otherMissing?.size ?? 0)));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as RetirementIdentity[]) {
      if (proof?.otherMissing?.has(row.id)) continue;
      if (staleRetirementRefusal(probe, row, subject.relative_path) !== null) continue;
      copies.set(row.id, row);
      if (copies.size === limit) return [...copies.values()];
    }
  }
  return [...copies.values()];
}

/** `absentIds`: database ids of records whose files are confirmed gone in the same request (#1215). */
export async function findSurvivingCopy(
  db: ServiceClient,
  stale: RetirementIdentity,
  absentIds: readonly string[] = [],
  otherMissing?: ReadonlySet<string>,
): Promise<RetirementIdentity | null> {
  return (await findArtworkCopies(db, stale, 1, { absentIds, otherMissing }))[0] ?? null;
}
