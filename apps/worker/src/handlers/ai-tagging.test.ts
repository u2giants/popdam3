import assert from "node:assert/strict";
import test from "node:test";
import { handleBulkAiTag, isRetryableStructuredOutputError, isVisualAnalysisUnavailableError, type AiTagRpcClient } from "./ai-tagging.js";
import { mergeProgress } from "../operation-progress.js";
import { setCentralModelsForTests } from "../shared-ai-config.js";
import { addNamedCharacters, validateTagAssetData } from "./ai-tagging-shared.js";
setCentralModelsForTests({ vision_tagging: { primary: "qwen/qwen3-vl-32b-instruct" } });

test("new executor aggregate errors retain same-model retry behavior", () => {
  assert.equal(isRetryableStructuredOutputError("Structured output failed: json_schema: no parsable JSON"), true);
  assert.equal(isRetryableStructuredOutputError("Structured output failed: data_inspection_failed"), false);
});

test("durable preparation classifies missing and inaccessible thumbnails as unavailable", () => {
  assert.equal(isVisualAnalysisUnavailableError(new Error("Asset has no thumbnail: fixture")), true);
  assert.equal(isVisualAnalysisUnavailableError(new Error("Thumbnail fetch HTTP 403")), true);
  assert.equal(isVisualAnalysisUnavailableError(new Error("Thumbnail fetch HTTP 404")), true);
  assert.equal(isVisualAnalysisUnavailableError(new Error("Thumbnail fetch HTTP 500")), false);
});

const IDS = [
  "123e4567-e89b-42d3-a456-426614174000",
  "223e4567-e89b-42d3-a456-426614174001",
];

type RpcResponse = { data: unknown; error: null | { message: string; code: string } };

function fakeClient(responses: RpcResponse[], calls: Array<Record<string, unknown>>): AiTagRpcClient {
  return {
    rpc: (async (name: string, params: Record<string, unknown>) => {
      assert.equal(name, "get_ai_tag_candidates");
      calls.push(params);
      const response = responses.shift();
      assert.ok(response, "unexpected RPC call");
      return response;
    }),
  };
}

function candidate(id: string, tier: number) {
  return {
    id,
    thumbnail_url: `https://example.invalid/${id}`,
    filename: `${id}.png`,
    relative_path: `/fixture/${id}.png`,
    style_group_id: null,
    primary_sort_tier: tier,
  };
}

test("explicit asset pages checkpoint and resume the remaining IDs without discovery", async () => {
  const ids = Array.from({ length: 23 }, (_, i) => `123e4567-e89b-42d3-a456-${String(i).padStart(12, "0")}`);
  const calls: Array<Record<string, unknown>> = [];
  const processed: string[] = [];
  const dependencies = {
    client: fakeClient([], calls),
    batchSize: 10,
    concurrency: 2,
    tagAsset: async (id: string) => {
      processed.push(id);
      return { outcome: "tagged" as const };
    },
  };
  const first = await handleBulkAiTag({ status: "running", cursor: 0, params: { asset_ids: ids } }, false, dependencies);
  assert.equal(first.done, false);
  assert.equal(first.tagged, 10);
  assert.equal(first.nextOffset, 10);
  assert.deepEqual(processed, ids.slice(0, 10));

  const second = await handleBulkAiTag({ status: "running", cursor: first.nextOffset, params: { asset_ids: ids } }, false, dependencies);
  assert.equal(second.done, false);
  assert.equal(second.tagged, 10);
  assert.equal(second.nextOffset, 20);

  const final = await handleBulkAiTag({ status: "running", cursor: second.nextOffset, params: { asset_ids: ids } }, false, dependencies);
  assert.equal(final.done, true);
  assert.equal(final.tagged, 3);
  assert.equal(final.nextOffset, 23);
  assert.deepEqual(processed, ids);
  assert.equal(calls.length, 0);
});

test("explicit asset pages stop at fifty and reject invalid cursors before tagging", async () => {
  let processed = 0;
  const ids = Array.from({ length: 60 }, (_, i) => `123e4567-e89b-42d3-a456-${String(i).padStart(12, "0")}`);
  const dependencies = {
    client: fakeClient([], []), batchSize: 500,
    tagAsset: async () => { processed++; return { outcome: "tagged" as const }; },
  };
  const page = await handleBulkAiTag({ status: "running", params: { asset_ids: ids } }, false, dependencies);
  assert.equal(processed, 50);
  assert.equal(page.nextOffset, 50);
  assert.equal(page.done, false);
  for (const cursor of [-1, 0.5, "ai1:1:fixture", Number.NaN, 61]) {
    const rejected = await handleBulkAiTag({ status: "running", cursor, params: { asset_ids: ids } }, false, dependencies);
    assert.equal(rejected.ok, false);
    assert.equal(processed, 50);
  }
});

test("single-asset forced tagging keeps its exact scope and finishes in one page", async () => {
  const processed: string[] = [];
  const result = await handleBulkAiTag(
    { status: "running", cursor: 0, params: { asset_ids: [IDS[0]] } }, true,
    {
      client: fakeClient([], []),
      tagAsset: async (id, force) => {
        assert.equal(force, true);
        processed.push(id);
        return { outcome: "tagged" };
      },
    }, true,
  );
  assert.deepEqual(processed, [IDS[0]]);
  assert.equal(result.done, true);
  assert.equal(result.tagged, 1);
  assert.equal(result.nextOffset, 1);
});

test("empty candidate page completes without an exact count", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const result = await handleBulkAiTag(
    { status: "running", cursor: 0 },
    false,
    { client: fakeClient([{ data: [], error: null }], calls), tagAsset: async () => ({ outcome: "tagged" }) },
  );

  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(result.nextOffset, 0);
  assert.deepEqual(calls[0], {
    p_mode: "untagged",
    p_limit: 50,
    p_after_tier: null,
    p_after_id: null,
    p_group_ids: null,
  });
  assert.equal("total_count" in result, false);
});

test("cursor advances past the final candidate even when that asset fails", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const result = await handleBulkAiTag(
    { status: "running", cursor: 0 },
    false,
    {
      client: fakeClient([{ data: [candidate(IDS[0], 1), candidate(IDS[1], 2)], error: null }], calls),
      tagAsset: async (id) => id === IDS[0] ? { outcome: "tagged" } : { outcome: "failed", error: "fixture failure" },
      concurrency: 2,
    },
  );

  assert.equal(result.done, false);
  assert.equal(result.tagged, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.nextOffset, `ai1:2:${IDS[1]}`);

  const nextCalls: Array<Record<string, unknown>> = [];
  const next = await handleBulkAiTag(
    { status: "running", cursor: result.nextOffset as string },
    false,
    { client: fakeClient([{ data: [], error: null }], nextCalls), tagAsset: async () => ({ outcome: "tagged" }) },
  );
  assert.equal(next.done, true);
  assert.equal(nextCalls[0].p_after_tier, 2);
  assert.equal(nextCalls[0].p_after_id, IDS[1]);
});

test("malformed and positive legacy cursors stop before querying", async () => {
  for (const cursor of ["bad-cursor", 60]) {
    const calls: Array<Record<string, unknown>> = [];
    const result = await handleBulkAiTag(
      { status: "running", cursor },
      false,
      { client: fakeClient([], calls), tagAsset: async () => ({ outcome: "tagged" }) },
    );
    assert.equal(result.ok, false);
    assert.equal(result.error_stage, "candidate_fetch");
    assert.equal(calls.length, 0);
  }
});

test("candidate timeout records its stage and reduces only after the first resume", async () => {
  const timeout = { data: null, error: { message: "canceling statement due to statement timeout", code: "57014" } };
  const initial = await handleBulkAiTag(
    { status: "running", cursor: 0, auto_resume_attempts: 0 },
    false,
    { client: fakeClient([timeout], []), tagAsset: async () => ({ outcome: "tagged" }) },
  );
  assert.equal(initial.error_code, "statement_timeout");
  assert.equal(initial.error_stage, "candidate_fetch");
  assert.equal(initial.retry_page_size, 50);

  const resumed = await handleBulkAiTag(
    { status: "running", cursor: 0, auto_resume_attempts: 1 },
    false,
    { client: fakeClient([timeout], []), tagAsset: async () => ({ outcome: "tagged" }) },
  );
  assert.equal(resumed.retry_page_size, 25);
});

test("group-scoped mode passes all mode and explicit group IDs", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const groupId = "323e4567-e89b-42d3-a456-426614174002";
  await handleBulkAiTag(
    { status: "running", cursor: 0, params: { group_ids: [groupId] } },
    true,
    { client: fakeClient([{ data: [], error: null }], calls), tagAsset: async () => ({ outcome: "tagged" }) },
  );
  assert.equal(calls[0].p_mode, "all");
  assert.deepEqual(calls[0].p_group_ids, [groupId]);
});

test("required asset scope fails closed before querying the whole library", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const result = await handleBulkAiTag(
    { status: "running" },
    true,
    { client: fakeClient([], calls), tagAsset: async () => ({ outcome: "tagged" }) },
    true,
  );

  assert.equal(result.ok, false);
  assert.equal(result.done, true);
  assert.match(result.error ?? "", /no asset ID/i);
  assert.equal(calls.length, 0);
});

test("no-preview assets are counted as visual analysis unavailable, not failed or tagged", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const result = await handleBulkAiTag(
    { status: "running", cursor: 0 },
    false,
    {
      client: fakeClient([{ data: [candidate(IDS[0], 1)], error: null }], calls),
      tagAsset: async () => ({ outcome: "visual_analysis_unavailable", error: "No thumbnail URL" }),
    },
  );

  assert.equal(result.tagged, 0);
  assert.equal(result.failed, 0);
  assert.equal(result.visual_analysis_unavailable, 1);
  assert.match((result.skip_samples as Array<{ reason: string }>)[0].reason, /unavailable/i);
});

test("invalid structured data receives only the existing bounded same-model retry classification", () => {
  assert.equal(isRetryableStructuredOutputError("Structured output failed: json_schema: Model returned invalid structured tag data: every asset tag confidence must be between 0 and 1"), true);
  assert.equal(isRetryableStructuredOutputError("DB write failed: invalid enum"), false);
  assert.equal(isRetryableStructuredOutputError("Structured output failed: data_inspection_failed: invalid structured tag data"), false);
});

test("parallel explicit pages dispatch once per asset and preserve numeric checkpoint", async () => {
  const ids = Array.from({length: 13}, (_, i) => `123e4567-e89b-42d3-a456-${String(i).padStart(12,"0")}`);
  const calls: Array<Record<string, unknown>> = [];
  const seen: Array<{id: string; model: string | undefined}> = [];
  let active = 0, peak = 0;
  const result = await handleBulkAiTag({run_id: "parallel", status: "running", cursor: 3, params: {asset_ids: ids}}, true, {
    client: fakeClient([], calls),
    parallelConfig: {run_id: "parallel", models: ["openai/gpt-6-luna", "google/gemini-2.5-flash"], concurrency: 4},
    tagAsset: async (id, _force, model, acceptedModels) => {
      assert.ok(acceptedModels?.includes("meta-direct/muse-spark-1.3-contributor"));
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      seen.push({id, model});
      active--;
      return {outcome: "tagged"};
    },
  });
  assert.equal(result.nextOffset, 7); assert.equal(result.tagged, 4); assert.equal(peak, 4);
  assert.deepEqual(new Set(seen.map(x => x.id)), new Set(ids.slice(3,7)));
  assert.equal(new Set(seen.map(x => x.model)).size, 2); assert.equal(calls.length, 0);
});

test("parallel trial holds at the saved boundary without fetching or submitting more assets", async () => {
  let submissions = 0;
  const result = await handleBulkAiTag({run_id: "trial", status: "running", cursor: 1, params: {asset_ids: IDS}}, true, {
    client: fakeClient([], []), parallelConfig: {run_id: "trial", models: ["openai/gpt-6-luna", "google/gemini-2.5-flash"], concurrency: 4, max_cursor: 1},
    tagAsset: async () => { submissions++; return {outcome: "tagged"}; },
  });
  assert.equal(submissions, 0); assert.equal(result.state_transition, "yield_without_save"); assert.equal(result.done, false);
});

test("parallel operation refuses to infer without its matching configuration", async () => {
  let submitted = false;
  const result = await handleBulkAiTag({run_id: "parallel", status: "running", cursor: 0, params: {asset_ids: IDS}}, true, {
    client: fakeClient([], []), tagAsset: async () => { submitted = true; return {outcome: "tagged"}; },
  }, true, true);
  assert.equal(result.ok, false); assert.equal(submitted, false);
});

test("a named character links only on an exact match in the licensor's records", async () => {
  const rows = [{ id: "11111111-1111-4111-8111-111111111111", name: "Venom ( Spider-Man )", status: "active" }, { id: "22222222-2222-4222-8222-222222222222", name: "Venom - Do Not Use", status: "active" }, { id: "33333333-3333-4333-8333-333333333333", name: "Dumbo (2019) - Live Action Film Elements", status: "active" }];
  const chain = (result: unknown): any => new Proxy(() => undefined, { get: (_t, key) => key === "then" ? (done: (v: unknown) => void) => done(result) : key === "maybeSingle" ? async () => result : () => chain(result), apply: () => chain(result) });
  const client = { schema: () => ({ from: () => chain({ data: rows, error: null }) }), from: () => chain({ data: null, error: null }) } as never;
  const asset = { licensor_id: "44444444-4444-4444-8444-444444444444", property_id: null, style_group_id: null, sku: null };
  assert.deepEqual(await addNamedCharacters(client, asset, [], ["Venom", "Dumbo", "Somebody Else"]), ["11111111-1111-4111-8111-111111111111"]);
  assert.deepEqual(await addNamedCharacters(client, asset, [], "nope"), []);
});

test("a named character links through a licensor alias when the label differs", async () => {
  const id = "abcdef12-5555-4555-8555-555555555555";
  const aliases = [
    { alias: "Hero", character: { id, name: "Licensor Hero", status: "active" } },
    { alias: "Retired", character: { id: "66666666-6666-4666-8666-666666666666", name: "Former Hero", status: "archived" } },
    { alias: "Venom", character: { id: "77777777-7777-4777-8777-777777777777", name: "Venom - Do Not Use", status: "active" } },
    { alias: "Mickey", character: { id: "88888888-8888-4888-8888-888888888888", name: "Mickey Logo", status: "active" } },
    { alias: "Dumbo", character: { id: "99999999-9999-4999-8999-999999999999", name: "Dumbo (general)", status: "active" } },
    { alias: "Hero - Do Not Use", character: { id, name: "Licensor Hero", status: "active" } },
  ];
  const chain = (result: unknown): any => new Proxy(() => undefined, { get: (_t, key) => key === "then" ? (done: (v: unknown) => void) => done(result) : key === "maybeSingle" ? async () => result : () => chain(result), apply: () => chain(result) });
  const client = { schema: () => ({ from: (table: string) => chain({ data: table === "character_alias" ? aliases : [], error: null }) }), from: () => chain({ data: null, error: null }) } as never;
  const asset = { licensor_id: "44444444-4444-4444-8444-444444444444", property_id: null, style_group_id: null, sku: null };
  assert.deepEqual(await addNamedCharacters(client, asset, [], ["Hero", "Retired", "Somebody Else"]), [id]);
  assert.deepEqual(await addNamedCharacters(client, asset, [id], ["Hero"]), [id]);
  for (const name of ["Venom", "Mickey", "Dumbo", "Hero - Do Not Use"]) {
    assert.deepEqual(await addNamedCharacters(client, asset, [], [name]), [], name);
  }
  const uppercaseId = id.toUpperCase();
  assert.deepEqual(await addNamedCharacters(client, asset, [uppercaseId], ["Hero"]), [uppercaseId]);
});


test("alias matching abstains on conflicting normalized characters and capped results", async () => {
  const first = "55555555-5555-4555-8555-555555555555";
  const second = "66666666-6666-4666-8666-666666666666";
  const existing = "77777777-7777-4777-8777-777777777777";
  const asset = { licensor_id: "44444444-4444-4444-8444-444444444444", property_id: null, style_group_id: null, sku: null };
  const resolve = async (aliases: Array<{ alias: string; character: { id: string; name: string; status: string } }>) => {
    const chain = (result: unknown): any => new Proxy(() => undefined, { get: (_t, key) => key === "then" ? (done: (v: unknown) => void) => done(result) : key === "maybeSingle" ? async () => result : () => chain(result), apply: () => chain(result) });
    const client = { schema: () => ({ from: (table: string) => chain({ data: table === "character_alias" ? aliases : [], error: null }) }), from: () => chain({ data: null, error: null }) } as never;
    return addNamedCharacters(client, asset, [existing], ["Hero"]);
  };
  const alias = (label: string, id: string) => ({ alias: label, character: { id, name: "Licensor Hero", status: "active" } });
  assert.deepEqual(await resolve([alias("Hero (A)", first), alias("Hero (B)", second)]), [existing]);
  assert.deepEqual(await resolve([alias("Hero (A)", first), alias("Hero aka Other", first)]), [existing, first]);
  assert.deepEqual(await resolve(Array.from({ length: 50 }, () => alias("Hero", first))), [existing]);
});

test("parallel untagged_only discovery queries untagged candidates when the caller requests all", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const result = await handleBulkAiTag(
    { run_id: "parallel-untagged", status: "running", cursor: 0 },
    true,
    {
      client: fakeClient([{ data: [candidate(IDS[0], 1)], error: null }], calls),
      parallelConfig: { run_id: "parallel-untagged", models: ["openai/gpt-6-luna"], concurrency: 2, discover: true, untagged_only: true },
      tagAsset: async () => ({ outcome: "tagged" }),
    },
  );
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].p_mode, "untagged");
});

test("parallel discovery checks once for remaining work after this run makes progress", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const empty = { data: [], error: null };
  const state = { run_id: "sweep", status: "running" as const, cursor: `ai1:2:${IDS[1]}` };
  const dependencies = {
    parallelConfig: { run_id: "sweep", models: ["openai/gpt-6-luna"], concurrency: 2, discover: true, untagged_only: true },
    tagAsset: async () => ({ outcome: "failed" as const, error: "permanent failure" }),
  };
  const run = (progress: Record<string, unknown>, responses: RpcResponse[], cursor = state.cursor) =>
    handleBulkAiTag({ ...state, cursor, progress }, true, { ...dependencies, client: fakeClient(responses, calls) });

  assert.equal((await run({ failed: 1 }, [empty])).done, true);
  const progress = { tagged: 1, failed: 1 };
  assert.equal((await run(progress, [empty, empty])).done, true);
  const error = await run(progress, [empty, { data: null, error: { code: "57014", message: "statement timeout" } }]);
  assert.equal(error.error_stage, "candidate_fetch");
  assert.equal(error.done, false);

  const retry = await run(progress, [empty, { data: [candidate(IDS[0], 1)], error: null }]);
  assert.equal(calls.at(-1)?.p_after_id, null);
  assert.equal(retry.failed, 1);
  assert.equal(retry.done, false);
  const checkpoint = mergeProgress("ai-tag-parallel", progress, retry);
  assert.equal((await run(checkpoint, [empty], retry.nextOffset as string)).done, true);
});

test("parallel untagged_only with explicit asset_ids fails closed before querying or tagging", async () => {
  const calls: Array<Record<string, unknown>> = [];
  let submitted = false;
  const result = await handleBulkAiTag(
    { run_id: "parallel-untagged", status: "running", cursor: 0, params: { asset_ids: IDS } },
    true,
    {
      client: fakeClient([], calls),
      parallelConfig: { run_id: "parallel-untagged", models: ["openai/gpt-6-luna"], concurrency: 2, discover: true, untagged_only: true },
      tagAsset: async () => {
        submitted = true;
        return { outcome: "tagged" as const };
      },
    },
  );
  assert.equal(result.ok, false);
  assert.match(result.error ?? "", /untagged_only requires discover/);
  assert.equal(calls.length, 0);
  assert.equal(submitted, false);
});

test("one through three tags fail the minimum tag count", () => {
  for (const count of [1, 2, 3]) {
    assert.throws(() => validateTagAssetData({ asset_tags: Array.from({ length: count }, () => ({})) }, "structured"), /asset_tags must contain 4-18 items/);
  }
});
