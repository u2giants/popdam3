import test from "node:test";
import assert from "node:assert/strict";
import { buildImageTaggingPrompt, type TaggingPromptAsset } from "./ai-tagging-shared.js";

function fixture(own: { data: string | null; error: { code: string } | null }, groupSku = "ZZ1") {
  const rpcs: unknown[] = [];
  const schemas: string[] = [];
  const table = (name: string) => {
    const row = name === "style_groups" ? { sku: groupSku, item_description: "Group plaque" } : null;
    const chain = {
      select: () => chain, eq: () => chain, in: () => chain, not: () => chain, order: () => chain, limit: () => chain,
      maybeSingle: async () => ({ data: row, error: null }),
      then: (resolve: (value: unknown) => void) => Promise.resolve({ data: [], error: null }).then(resolve),
    };
    return chain;
  };
  const client = {
    from: table,
    schema: (name: string) => { schemas.push(name); return { from: table }; },
    rpc: async (name: string, params: unknown) => { rpcs.push([name, params]); return own; },
  } as never;
  return { client, rpcs, schemas };
}
const asset: TaggingPromptAsset = {
  id: "a", filename: "a.png", relative_path: null, file_type: "png", tags: null, sku: "ZZ1", licensor_id: null, property_id: null, style_group_id: null,
};

test("a file without a Style Group is tagged with its own product description", async () => {
  const f = fixture({ data: "Own plaque", error: null });
  assert.match(await buildImageTaggingPrompt(asset, { client: f.client }), /"Own plaque"/);
  assert.deepEqual(f.rpcs, [["get_sku_human_description", { p_sku: "ZZ1" }]]);
  assert.ok(!f.schemas.includes("dam"));
});

test("a file in a Style Group keeps the group's description and asks for nothing else", async () => {
  const f = fixture({ data: "Own plaque", error: null });
  const prompt = await buildImageTaggingPrompt({ ...asset, style_group_id: "g" }, { client: f.client });
  assert.match(prompt, /"Group plaque"/);
  assert.doesNotMatch(prompt, /Own plaque/);
  const other = fixture({ data: "Own plaque", error: null }, "ZZ2");
  assert.doesNotMatch(await buildImageTaggingPrompt({ ...asset, style_group_id: "g" }, { client: other.client }), /plaque/);
  assert.deepEqual([...f.rpcs, ...other.rpcs], []);
});

test("a missing or failed description leaves the prompt without one", async () => {
  for (const answer of [{ data: null, error: null }, { data: null, error: { code: "PGRST202" } }]) {
    assert.doesNotMatch(await buildImageTaggingPrompt(asset, { client: fixture(answer).client }), /Authoritative product/);
  }
});

test("a file without a style number asks for no description", async () => {
  const f = fixture({ data: "Own plaque", error: null });
  await buildImageTaggingPrompt({ ...asset, sku: null }, { client: f.client });
  assert.deepEqual(f.rpcs, []);
});
