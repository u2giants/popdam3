import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { computeContentSha256 } from "../apps/bridge-agent/src/content-sha256.ts";
import { findArtworkCopies, findSurvivingCopy } from "../supabase/functions/_shared/surviving-copy.ts";
import { staleRetirementRefusal } from "../supabase/functions/_shared/stale-asset-retirement.ts";

test("a failed whole-file read yields no hash, and a successful read hashes all bytes", async () => {
  const path = fileURLToPath(import.meta.url);
  assert.equal(await computeContentSha256(path + "/missing"), null);
  assert.equal(await computeContentSha256(path), createHash("sha256").update(await readFile(path)).digest("hex"));
});

test("retirement and restore find renamed copies across tiers and keep the absence guard", async () => {
  const subject = { id: "1", relative_path: "old/a", filename: "a", file_size: 5, quick_hash: "q",
    nas_volume: "v", nas_ino: "42", content_sha256: "full", is_deleted: false };
  const inode = { ...subject, id: "2", relative_path: "new/b", filename: "b" };
  const content = { ...inode, id: "3", nas_ino: "43" };
  const hint = { ...subject, id: "4", relative_path: "new/a", nas_ino: null, content_sha256: null };
  const db = { from() {
    let rows = [subject, inode, content, hint, { ...content, id: "5", is_deleted: true }];
    return {
      select() { return this; },
      eq(k, v) { rows = rows.filter(row => row[k] === v); return this; },
      neq(k, v) { rows = rows.filter(row => row[k] !== v); return this; },
      is(k, v) { rows = rows.filter(row => (row[k] ?? null) === v); return this; },
      limit(n) { return { data: rows.slice(0, n) }; },
    };
  } };
  assert.deepEqual(await findArtworkCopies(db, subject, 20), [inode, content, hint]);
  assert.equal(await findSurvivingCopy(db, { ...subject, is_deleted: true }), inode);
  assert.equal(await findSurvivingCopy(db, subject, [], new Set(["2", "3", "4"])), null);
  assert.equal(await findSurvivingCopy(db, subject, [], new Set(["2"])), content);
  assert.equal(staleRetirementRefusal(subject, { ...inode, content_sha256: null }, "old/a"), null);
  assert.equal(staleRetirementRefusal(subject, content, "old/a"), null);
  assert.equal(staleRetirementRefusal(subject, content, "elsewhere"), "path_changed_since_check");
});
