import assert from "node:assert/strict";
import test from "node:test";
import { isProviderRulesUnavailable, pageHitProviderRulesOutage, PROVIDER_RULES_PAUSE_ERROR } from "./ai-tagging.js";
import { PROVIDER_REGISTRY_UNAVAILABLE } from "../provider-registry.js";
import { classifyError } from "../operation-loop.js";
import { isTransientInterruption } from "../operation-retry.js";

test("provider rules outage pause error classifies as a transient, auto-resumable interruption", () => {
  const reason = classifyError(PROVIDER_RULES_PAUSE_ERROR);
  assert.equal(reason, "gateway_timeout");
  assert.equal(isTransientInterruption(reason), true);
});

test("detects the provider rules outage in per-picture results", () => {
  assert.equal(isProviderRulesUnavailable(new Error(PROVIDER_REGISTRY_UNAVAILABLE)), true);
  assert.equal(isProviderRulesUnavailable("AI call error: something else"), false);
  const tagged = { status: "fulfilled" as const, value: { outcome: "tagged" } };
  const outage = { status: "fulfilled" as const, value: { outcome: "failed", error: `AI call error: ${PROVIDER_REGISTRY_UNAVAILABLE}` } };
  const other = { status: "fulfilled" as const, value: { outcome: "failed", error: "AI call error: bad JSON" } };
  assert.equal(pageHitProviderRulesOutage([tagged, outage]), true);
  assert.equal(pageHitProviderRulesOutage([tagged, other]), false);
  assert.equal(pageHitProviderRulesOutage([{ status: "rejected", reason: new Error(PROVIDER_REGISTRY_UNAVAILABLE) }]), true);
});
