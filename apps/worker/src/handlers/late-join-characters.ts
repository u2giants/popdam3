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
import { DEFERRED_CHARACTER_EVIDENCE, GROUP_SHOT_CHARACTER_ID, NAMED_CHARACTER_EVIDENCE, linkedCharacterIds, namedCharacterPosition } from "./tag-finish.js";

const PAGE = 200;

type Joined = { id: string; sku: string | null; style_group_id: string; licensor_id: string | null; property_id: string | null };
type SavedName = { asset_id: string; tag: string; evidence: unknown };

function rows<T>(result: { data: unknown; error: { message: string } | null }, what: string): T[] {
  if (result.error) throw new Error(`Late-join character links: ${what} failed: ${result.error.message}`);
  return (result.data ?? []) as T[];
}

/** Returns how many files gained links. */
export async function linkLateJoinCharacters(client: DB): Promise<number> {
  let linked = 0;
  let groupShotExists: boolean | undefined;
  // File edits are not proof of a join. Revisit only names deferred at tagging,
  // even when the product gained its license without any change to the file.
  let cursor: string | undefined;
  const evidence = JSON.stringify([NAMED_CHARACTER_EVIDENCE, DEFERRED_CHARACTER_EVIDENCE]);
  for (;;) {
    const query = client.from("assets")
      .select("id, sku, style_group_id, licensor_id, property_id, asset_tags!inner()")
      .eq("is_deleted", false).not("style_group_id", "is", null).not("ai_tagged_at", "is", null)
      .eq("asset_tags.source", "ai").eq("asset_tags.status", "active").contains("asset_tags.evidence", evidence)
      .order("id", { ascending: true }).limit(PAGE);
    if (cursor) query.gt("id", cursor);
    const joined = rows<Joined>(await query, "file read");
    if (joined.length) {
      const saved = rows<SavedName>(await client.from("asset_tags").select("asset_id, tag, evidence")
        .in("asset_id", joined.map(file => file.id)).eq("source", "ai").eq("status", "active")
        .contains("evidence", evidence), "saved name read");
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
    if (joined.length < PAGE) return linked;
    cursor = joined[joined.length - 1].id;
  }
}
