import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { requirePooledModel, setModelPoolForTests, isModelNotInPoolError } from "./model-pool.js";
import { modelPoolRefusal, unpooledAssignments } from "./model-pool-core.js";
import { chatCompletion, isTerminalOpenRouterError } from "./openrouter.js";
import { subqChat } from "./subq.js";
import { scaleDownTagImage } from "./scaledown.js";
import { prepareProviderBatch } from "./batch-provider.js";

const POOL = {
  openrouter: ["z-ai/glm-5.3-flash", "openai/gpt-6-luna"],
  "anthropic-direct": ["anthropic-direct/claude-haiku-5-5"],
  "scaledown-direct": ["scaledown/summarize"],
  "subq-direct": ["subq-direct/subq-savant-1.4"],
};

test("core rule: listed models pass, everything else is refused", () => {
  assert.equal(modelPoolRefusal("z-ai/glm-5.3-flash", POOL), null);
  assert.equal(modelPoolRefusal("scaledown/summarize", POOL), null);
  assert.equal(modelPoolRefusal("subq-direct/subq-savant-1.4", POOL), null);
  assert.match(modelPoolRefusal("qwen/qwen3-vl-32b-instruct", POOL) ?? "", /not in the Model Pool \(openrouter\)/);
  assert.match(modelPoolRefusal("meta-direct/muse", POOL) ?? "", /meta-direct/);
  assert.match(modelPoolRefusal("scaledown/extract", POOL) ?? "", /not in the Model Pool/);
  // Missing or unreadable pool fails closed.
  assert.match(modelPoolRefusal("z-ai/glm-5.3-flash", null) ?? "", /not set or could not be read/);
  // admin_config row shape { value: {...} } is accepted.
  assert.equal(modelPoolRefusal("openai/gpt-6-luna", { value: POOL }), null);
});

test("unpooledAssignments lists every assigned model the pool would refuse", () => {
  assert.deepEqual(unpooledAssignments({
    vision_tagging: "z-ai/glm-5.3-flash",
    rich_pdf_extraction: "deepseek/deepseek-v4.1-flash-1017",
    vision_tagging_provider: "",
    pdf_extraction: "scaledown/summarize",
  }, POOL), [["rich_pdf_extraction", "deepseek/deepseek-v4.1-flash-1017"]]);
});

test("worker refuses an unpooled model before any provider request", async () => {
  setModelPoolForTests(POOL);
  try {
    await assert.doesNotReject(requirePooledModel("openai/gpt-6-luna"));
    const refused = (fn: () => Promise<unknown>) => assert.rejects(fn, (e: unknown) => isModelNotInPoolError(e));
    await refused(() => chatCompletion("key", { model: "qwen/qwen3-vl-32b-instruct", messages: [{ role: "user", content: "x" }] }));
    await refused(() => subqChat({ apiKey: "k", model: "subq-direct/other", system: "s", user: "u", fetchImpl: (() => { throw new Error("network must not be used"); }) as typeof fetch }));
    await refused(() => scaleDownTagImage("scaledown/extract", "p", { base64: "", mimeType: "image/png" }, 1000, "k"));
    await refused(() => prepareProviderBatch("openrouter", [{ customId: "a", request: { model: "minimax/minimax-m3", messages: [] } }]));
  } finally {
    setModelPoolForTests(null);
  }
});

test("pool refusal is terminal: no retries", async () => {
  setModelPoolForTests({});
  try {
    const error = await requirePooledModel("z-ai/glm-5.3-flash").catch((e) => e);
    assert.equal(isTerminalOpenRouterError(error), true);
  } finally {
    setModelPoolForTests(null);
  }
});

test("worker, edge, and agent copies of the pool rule are identical", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(here, "../../..");
  const read = (p: string) => readFileSync(path.join(root, p), "utf8").replace(/\r\n/g, "\n");
  const canonical = read("supabase/functions/_shared/model-pool-core.ts");
  assert.equal(read("apps/worker/src/model-pool-core.ts"), canonical);
  assert.equal(read("packages/agent-common/src/model-pool-core.ts"), canonical);
});
