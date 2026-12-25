/**
 * Character links for files tagged before they joined a product (#2347).
 *
 * A file with no licensor gets no character links: tagging saves the names it saw
 * only as tags. Once the file is in a licensed product, those saved names are looked
 * up with the same rules as tagging. No AI call is made, and a file that already has
 * a link is never touched.
 *
 * Only tags that carry a position count. Older tags are marked only when the model did
 * not also write the name as a tag itself, so they often miss the main character. A
 * partial set would be final, because a linked file is skipped.
 */

import type { DB } from "../supabase.js";
import { addNamedCharacters } from "./ai-tagging-shared.js";
import { GROUP_SHOT_CHARACTER_ID, NAMED_CHARACTER_EVIDENCE, linkedCharacterIds, namedCharacterPosition } from "./tag-finish.js";

/** A full or manual rebuild has no lower bound. This covers the week since the last full run, so a failed night heals. */
const LOOKBACK_MS = 8 * 24 * 60 * 60 * 1000;
const PAGE = 200;

type Joined = { id: string; sku: string | null; style_group_id: string; licensor_id: string | null; property_id: string | null; ai_tagged_at: string; style_group_changed_at: string };
type SavedName = { asset_id: string; tag: string; evidence: unknown };

export function lateJoinSince(changedSince: string | null | undefined, now = Date.now()): string {
  return changedSince ?? new Date(now - LOOKBACK_MS).toISOString();
}

function rows<T>(result: { data: unknown; error: { message: string } | null }, what: string): T[] {
  if (result.error) throw new Error(`Late-join character links: ${what} failed: ${result.error.message}`);
  return (result.data ?? []) as T[];
}

/** Returns how many files gained links. */
export async function linkLateJoinCharacters(client: DB, since: string): Promise<number> {
  let linked = 0;
  let groupShotExists: boolean | undefined;
  for (let cursor = since; ;) {
    const page = rows<Joined>(await client.from("assets")
      .select("id, sku, style_group_id, licensor_id, property_id, ai_tagged_at, style_group_changed_at")
      .eq("is_deleted", false).not("style_group_id", "is", null).not("ai_tagged_at", "is", null)
      .gt("style_group_changed_at", cursor).order("style_group_changed_at", { ascending: true }).limit(PAGE), "file read");
    const joined = page.filter(file => Date.parse(file.ai_tagged_at) < Date.parse(file.style_group_changed_at));
    if (joined.length) {
      const saved = rows<SavedName>(await client.from("asset_tags").select("asset_id, tag, evidence")
        .in("asset_id", joined.map(file => file.id)).eq("source", "ai").eq("status", "active")
        .contains("evidence", JSON.stringify([NAMED_CHARACTER_EVIDENCE])), "saved name read");
      for (const file of joined) {
        const names = saved.filter(row => row.asset_id === file.id && namedCharacterPosition(row.evidence) !== null)
          .sort((a, b) => namedCharacterPosition(a.evidence)! - namedCharacterPosition(b.evidence)!).map(row => row.tag);
        if (!names.length) continue;
        const existing = rows(await client.from("asset_characters").select("character_id").eq("asset_id", file.id).limit(1), "link read");
        if (existing.length) continue;
        const characterIds = await addNamedCharacters(client, file, [], names);
        if (!characterIds.length) continue;
        groupShotExists ??= rows(await client.schema("core").from("character").select("id").eq("id", GROUP_SHOT_CHARACTER_ID).limit(1), "group shot read").length > 0;
        const links = linkedCharacterIds(characterIds, groupShotExists).map(character_id => ({ asset_id: file.id, character_id }));
        rows(await client.from("asset_characters").upsert(links, { onConflict: "asset_id,character_id", ignoreDuplicates: true }), "link save");
        linked++;
      }
    }
    if (page.length < PAGE) return linked;
    cursor = page[page.length - 1].style_group_changed_at;
  }
}
