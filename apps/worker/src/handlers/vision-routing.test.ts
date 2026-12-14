import assert from "node:assert/strict";
import test from "node:test";
import { routeVisionModels, VISION_ROUTE_TARGET } from "./ai-tagging.js";

const pin = { providerPin: null };

test("Gemini is never used for image tagging: routed to Muse Ember 1.1 (#1952)", () => {
  for (const primary of ["google-direct/gemini-2.5-flash:batch", "google/gemini-3.5-flash-lite"]) {
    assert.equal(routeVisionModels({ primary, fallback: null, ...pin }).primary, VISION_ROUTE_TARGET);
  }
  assert.equal(routeVisionModels({ primary: "qwen/qwen3-vl-32b-instruct", fallback: "google-direct/gemini-2.5-flash:batch", ...pin }).fallback, VISION_ROUTE_TARGET);
});

test("GLM batch, down upstream, is routed to Muse Ember 1.1; regular GLM is kept", () => {
  assert.equal(routeVisionModels({ primary: "z-ai/glm-5.3-flash:batch", fallback: "z-ai/glm-5.3-flash", ...pin }).primary, VISION_ROUTE_TARGET);
  assert.equal(routeVisionModels({ primary: "z-ai/glm-5.3-flash", fallback: "z-ai/glm-5.3-flash:batch", ...pin }).fallback, VISION_ROUTE_TARGET);
  const models = { primary: VISION_ROUTE_TARGET, fallback: "z-ai/glm-5.3-flash", ...pin };
  assert.equal(routeVisionModels(models), models);
});
