import { describe, expect, it } from "vitest";
import { centralModelConfig } from "./central-model-config.ts";

describe("model settings answered from the POP Admin Portal", () => {
  it("follows the portal: a model ticked or cleared there changes what PopDAM allows", () => {
    const assignments = [
      { feature_key: "vision_tagging", primary_model: "meta-direct/a", fallback_model: "z-ai/b" },
      { feature_key: "pdf_sample_vision", primary_model: "meta-direct/s", fallback_model: null },
    ];
    const config = centralModelConfig({ assignments, pool: [{ provider_endpoint: "meta-direct", allowed_model_ids: ["meta-direct/a"] }] });
    expect(config).toEqual({
      AI_MODEL_POOL: { "meta-direct": ["meta-direct/a"] },
      AI_TASK_MODELS: { vision_tagging: "meta-direct/a", vision_tagging_fallback: "z-ai/b", pdf_sample_vision: "meta-direct/s" },
      PDF_EXTRACTION_CONFIG: { ai_vision_model_id: "meta-direct/s" },
      AI_MODELS: [],
    });
  });

  it("allows nothing when the portal cannot be read", () => {
    expect(centralModelConfig(null)).toEqual({ AI_MODEL_POOL: null, AI_TASK_MODELS: {}, PDF_EXTRACTION_CONFIG: null, AI_MODELS: [] });
  });
});
