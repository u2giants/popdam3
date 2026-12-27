/**
 * An interrupted run repeats its last batch when the save after it was lost
 * (#2105). Repeating it must write nothing different and count nothing twice.
 */
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { handleRefreshGroupMetadata, type RefreshGroupRow, type StoredAuthoritativeTag } from "./handlers/group-metadata-refresh.js";
import { handleRelinkOrphanedAssets } from "./handlers/relink-orphaned.js";
import { dispatch } from "./operation-dispatch.js";
import { mergeProgress } from "./operation-progress.js";
import type { DB } from "./supabase.js";
import type { OpState } from "./types.js";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const at = (cursor: number | string, params?: Record<string, unknown>) => ({ status: "running", cursor, params }) as OpState;

/** Answers every database call and records what was asked. */
function answerCalls(t: TestContext, answer: (name: string) => unknown) {
  const calls: Array<{ name: string; body: unknown }> = [];
  t.mock.method(console, "error", () => undefined);
  t.mock.method(globalThis, "fetch", async (url: unknown, init?: RequestInit) => {
    const name = new URL(String((url as Request).url ?? url)).pathname.split("/").pop()!;
    calls.push({ name, body: init?.body ? JSON.parse(String(init.body)) : null });
    const value = answer(name);
    return value instanceof Error
      ? Response.json({ message: value.message, code: "57014" }, { status: 500 })
      : Response.json(value);
  });
  return calls;
}

test("Reconcile Stats asks for the same groups again and does not add their number twice", async (t) => {
  const calls = answerCalls(t, () => [{ next_cursor: B, processed: 100, sub: "counts", done: false }]);
  const first = await dispatch("reconcile-style-group-stats", at(`counts:${A}`));
  const again = await dispatch("reconcile-style-group-stats", at(`counts:${A}`));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], calls[0]);
  assert.equal((calls[0].body as { p_cursor: string }).p_cursor, A);
  assert.deepEqual(again, first);
  assert.equal(mergeProgress("reconcile-style-group-stats", { counts_processed: 100 }, again).counts_processed, 100);
});

test("Tag PopSG Files repeats the same folders", async (t) => {
  const calls = answerCalls(t, () => [{ next_cursor: null, folders_processed: 3, relationships_written: 4, done: true }]);
  const cursor = `consensus:${Buffer.from("root folder").toString("base64url")}`;
  await dispatch("tag-popsg-files", at(cursor, { rebuild: true }));
  await dispatch("tag-popsg-files", at(cursor, { rebuild: true }));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1], calls[0]);
  assert.equal((calls[0].body as { p_after_key: string }).p_after_key, "root folder");
});

test("Tag PopSG Files does not count its last files when the folder step after them fails", async (t) => {
  const calls = answerCalls(t, (name) => name === "refresh_style_guide_folder_consensus_batch" ? new Error("statement timeout") : []);
  const result = await dispatch("tag-popsg-files", at(A, { rebuild: true }));
  assert.equal(result.ok, false);
  assert.deepEqual([...new Set(calls.map(call => call.name))], ["get_style_guide_deterministic_tag_batch_v2", "refresh_style_guide_folder_consensus_batch"]);
  const { p_after_id, p_rebuild } = calls[0].body as Record<string, unknown>;
  assert.deepEqual([p_after_id, p_rebuild], [A, true], "the run keeps its position and settings");
});

test("Refresh Group Metadata leaves a group alone the second time", async () => {
  const group = {
    id: B, product_category: "Drinkware", group_ai_description: "Mug", group_ai_description_source: "group_ai",
    group_ai_description_model: "m", group_ai_evidence_asset_ids: [], group_ai_tagged_at: null,
  } as RefreshGroupRow;
  let stored: StoredAuthoritativeTag[] = [];
  const writes: string[] = [];
  const run = () => handleRefreshGroupMetadata(at(A), {
    fetchGroups: async () => [group],
    fetchAuthoritativeTags: async () => stored,
    restoreProvenance: async () => {},
    client: {
      rpc: async (name: string, params: Record<string, unknown>) => {
        writes.push(name);
        if (name === "replace_style_group_ai_profile") {
          stored = (params.p_tags as Array<{ tag: string; category: string; status?: string }>)
            .map(tag => ({ style_group_id: B, tag: tag.tag, category: tag.category, status: tag.status ?? "accepted" }));
        }
        return { data: null, error: null };
      },
    },
  });
  assert.equal((await run()).refreshed, 1);
  writes.length = 0;
  const again = await run();
  assert.deepEqual([again.refreshed, again.unchanged, again.failed], [0, 1, 0]);
  assert.deepEqual(writes, ["refresh_dam_search_documents_batch"], "only the search entry is rebuilt");
});

test("Relink Orphaned Assets finds nothing left to link the second time", async () => {
  const files = [{ id: B, relative_path: "Art/Mugs/x.psd", style_group_id: null as string | null }];
  let writes = 0;
  const from = (table: string) => {
    let patch: { style_group_id: string } | null = null;
    const query: Record<string, unknown> = {
      update: (value: { style_group_id: string }) => { patch = value; return query; },
      then: (resolve: (value: unknown) => unknown) => {
        const orphans = files.filter(file => file.style_group_id === null).map(file => ({ ...file }));
        if (patch) { writes += 1; for (const file of files) file.style_group_id ??= patch.style_group_id; }
        return Promise.resolve(resolve({ data: table === "assets" ? orphans : [{ id: A, folder_path: "Art/Mugs/" }], error: null }));
      },
    };
    for (const step of ["select", "is", "not", "eq", "gt", "in", "order", "limit"]) query[step] = () => query;
    return query;
  };
  const run = () => handleRelinkOrphanedAssets(at(A), { from } as unknown as DB);
  assert.equal((await run()).relinked, 1);
  assert.equal((await run()).relinked, 0);
  assert.equal(writes, 1);
});

test("Reprocess Metadata adds up its pages under the names the screen reads", () => {
  const page = { ok: true, done: false, nextOffset: 25, checked: 25, updated: 3, unresolved_licensor: 1, unresolved_property: 2, total_count: 60 };
  const first = mergeProgress("reprocess-metadata", {}, page);
  const second = mergeProgress("reprocess-metadata", first, { ...page, total_count: 0 });
  assert.deepEqual(second, { assets_checked: 50, updated: 6, unresolved_licensor: 2, unresolved_property: 4, grand_total: 60 });
});
