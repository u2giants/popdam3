import assert from "node:assert/strict";
import test from "node:test";
import { groupAssetLookupPaths } from "./asset-lookup-groups.ts";

test("500 punctuation-heavy paths fit fully encoded requests and retain lookup order", () => {
  const paths = Array.from({ length: 500 }, (_, i) => `Art/設計 (Final) !'()* +,/${i}.ai`);
  const groups = groupAssetLookupPaths([...paths, paths[0]]);
  assert.ok(groups.length > 1);
  assert.deepEqual(groups.flat(), paths);
  for (const group of groups) {
    const url = new URL("https://project.supabase.co/rest/v1/assets");
    url.searchParams.set("select", "relative_path,filename,modified_at,file_size,quick_hash,thumbnail_url,thumbnail_error,hires_url,width,height");
    url.searchParams.set("relative_path", `in.(${group.map((p) => `"${p}"`).join(",")})`);
    url.searchParams.set("is_deleted", "eq.false");
    assert.ok(url.href.length <= 8000);
  }
});

test("a full group fits exactly and an oversized path leaves its neighbors searchable", () => {
  const full = "a".repeat(7488 - 9);
  assert.deepEqual(groupAssetLookupPaths([full, full + "b", "next"]), [[full], ["next"]]);
  assert.deepEqual(groupAssetLookupPaths([]), []);
});
