import { describe, expect, it } from "vitest";
import {
  buildOpenRouterPublicIndex,
  mapAnthropicDirectModels,
  mapMetaDirectModels,
  mapOpenAiDirectModels,
  mapScaleDownDirectModels,
  SCALEDOWN_DIRECT_MODELS,
} from "./ai-provider-catalog.ts";

const publicIndex = buildOpenRouterPublicIndex([
  {
    id: "openai/gpt-5",
    name: "OpenAI: GPT-5",
    context_length: 400000,
    architecture: { input_modalities: ["text", "image"] },
    supported_parameters: ["tools", "tool_choice", "structured_outputs", "response_format"],
    pricing: { prompt: "0.00000125", completion: "0.00001" },
  },
  {
    id: "anthropic/claude-sonnet-4.5",
    name: "Anthropic: Claude Sonnet 4.5",
    context_length: 200000,
    architecture: { input_modalities: ["text", "image"] },
    supported_parameters: ["tools", "tool_choice", "structured_outputs"],
    pricing: { prompt: "0.000003", completion: "0.000015" },
  },
  {
    id: "scaledown/classify-1",
    name: "ScaleDown Classify",
    pricing: { prompt: "0.00000005", completion: "0" },
  },
]);

describe("ai-provider-catalog", () => {
  it("maps live OpenAI models with OpenRouter twin pricing and non-chat defaults", () => {
    const models = mapOpenAiDirectModels(
      {
        data: [
          { id: "gpt-5" },
          { id: "text-embedding-3-large" },
        ],
      },
      publicIndex,
    );

    expect(models.map((m) => m.id)).toEqual([
      "openai-direct/gpt-5",
      "openai-direct/text-embedding-3-large",
    ]);
    expect(models[0].pricing).toEqual({ prompt: "0.00000125", completion: "0.00001" });
    expect(models[0].image_input).toBe(true);
    expect(models[0].supports_tools).toBe(true);
    expect(models[1].image_input).toBe(false);
    expect(models[1].supports_tools).toBe(false);
  });

  it("maps live Anthropic models and matches OpenRouter dotted/dated twins", () => {
    const models = mapAnthropicDirectModels(
      {
        data: [
          { id: "claude-sonnet-4-5-20250929", display_name: "Claude Sonnet 4.5" },
          { id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5" },
        ],
      },
      publicIndex,
    );

    expect(models.map((m) => m.id)).toEqual([
      "anthropic-direct/claude-haiku-5-5",
      "anthropic-direct/claude-sonnet-4-5-20250929",
    ]);
    expect(models[1].name).toBe("Claude Sonnet 4.5 (direct API)");
    expect(models[1].pricing).toEqual({ prompt: "0.000003", completion: "0.000015" });
    expect(models[0].image_input).toBe(true);
    expect(models[0].supports_tools).toBe(true);
  });

  it("returns all four ScaleDown models when ScaleDown has no list endpoint", () => {
    const models = mapScaleDownDirectModels(null, publicIndex);
    expect(models.map((m) => m.id)).toEqual([
      "scaledown/classify",
      "scaledown/compress",
      "scaledown/extract",
      "scaledown/summarize",
    ]);
    expect(models.find((m) => m.id === "scaledown/summarize")?.image_input).toBe(true);
    expect(models.find((m) => m.id === "scaledown/classify")?.image_input).toBe(false);
  });

  it("merges live Meta models while keeping built-in fallback metadata", () => {
    const fallback = [SCALEDOWN_DIRECT_MODELS[3]].map((m) => ({
      ...m,
      id: "meta-direct/muse-spark-1.3-contributor",
      name: "Meta Muse Spark 1.3 Contributor (direct API; training data enabled)",
    }));
    const models = mapMetaDirectModels(
      { data: [{ id: "muse-spark-1.3-contributor" }, { id: "llama-4-maverick" }] },
      fallback,
      publicIndex,
    );
    expect(models.map((m) => m.id)).toEqual([
      "meta-direct/llama-4-maverick",
      "meta-direct/muse-spark-1.3-contributor",
    ]);
    expect(models[1].name).toContain("training data enabled");
  });
});
