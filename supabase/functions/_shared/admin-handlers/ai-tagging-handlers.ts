/**
 * AI tagging admin-api handlers.
 *
 * Bulk AI tagging (bulk-ai-tag / bulk-ai-tag-all) was removed: the Railway
 * worker handles all bulk tagging via persistent operations. Only lightweight
 * read-only helpers remain here.
 */

import { countOrThrow, rowOrThrow } from "../db-result.ts";
import { typedServiceClient as serviceClient } from "../typed-client.ts";
import { err, json } from "../http.ts";

// ── count-untagged-assets ────────────────────────────────────────────

export async function handleCountUntaggedAssets() {
  const db = serviceClient();

  // Fetch style_group_ids that already have a tagged asset (Set for O(1) lookup)
  const taggedGroupRows = rowOrThrow(
    await db
      .from("assets")
      .select("style_group_id")
      .eq("is_deleted", false)
      .eq("status", "tagged")
      .not("ai_tagged_at", "is", null)
      .not("style_group_id", "is", null)
      .limit(100_000),
    "the tagged groups",
  );

  const taggedGroupSet = new Set<string>(
    (taggedGroupRows ?? []).map((r) => r.style_group_id as string),
  );

  // Fetch style_group_ids that have taggable assets (non-packaging, with thumbnail)
  const taggableGroupRows = rowOrThrow(
    await db
      .from("assets")
      .select("style_group_id")
      .eq("is_deleted", false)
      .not("thumbnail_url", "is", null)
      .not("style_group_id", "is", null)
      .not("primary_sort_tier", "in", "(5,9)")
      .limit(100_000),
    "the taggable groups",
  );

  const taggableGroupSet = new Set<string>(
    (taggableGroupRows ?? []).map((r) => r.style_group_id as string),
  );

  let groupsNeedingTag = 0;
  for (const id of taggableGroupSet) {
    if (!taggedGroupSet.has(id)) groupsNeedingTag++;
  }

  const ungroupedCount = countOrThrow(
    await db
      .from("assets")
      .select("*", { count: "exact", head: true })
      .eq("is_deleted", false)
      .not("thumbnail_url", "is", null)
      .is("style_group_id", null)
      .neq("status", "tagged")
      .not("primary_sort_tier", "in", "(5,9)"),
    "the number of files without a group",
  );

  const totalWithThumb = countOrThrow(
    await db
      .from("assets")
      .select("*", { count: "exact", head: true })
      .eq("is_deleted", false)
      .not("thumbnail_url", "is", null),
    "the number of files with a thumbnail",
  );

  const smartCount = groupsNeedingTag + ungroupedCount;

  return json({
    ok: true,
    count: smartCount,
    totalWithThumbnails: totalWithThumb,
    waitingForSiblings: 0,
  });
}
