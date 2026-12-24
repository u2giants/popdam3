import assert from "node:assert/strict";
import test from "node:test";
import { alertMissingCentralKey, resetTeamsAlertsForTests } from "./teams-alert.js";

test("missing-key alert posts a Teams card once per provider+status per hour", async () => {
  resetTeamsAlertsForTests();
  const bodies: string[] = [];
  const f = (async (_u: unknown, init?: RequestInit) => { bodies.push(String(init?.body)); return new Response("", { status: 202 }); }) as typeof fetch;
  assert.equal(await alertMissingCentralKey("zai", "missing", "CENTRAL_AI_KEY_UNAVAILABLE: x", f, "https://hook", 0), "delivered");
  assert.equal(await alertMissingCentralKey("zai", "missing", "again", f, "https://hook", 1000), "suppressed");
  assert.equal(await alertMissingCentralKey("zai", "missing", "later", f, "https://hook", 3_700_000), "delivered");
  assert.equal(bodies.length, 2);
  assert.match(bodies[0], /AdaptiveCard/);
  assert.match(bodies[0], /AI key unavailable \(zai\)/);
  resetTeamsAlertsForTests();
});

test("unset destination is reported, and a failed delivery retries next time", async () => {
  resetTeamsAlertsForTests();
  assert.equal(await alertMissingCentralKey("subq", "missing", "m", fetch, "", 0), "destination_unconfigured");
  const bad = (async () => new Response("", { status: 500 })) as typeof fetch;
  assert.equal(await alertMissingCentralKey("straitly", "missing", "m", bad, "https://hook", 0), "delivery_failed");
  const ok = (async () => new Response("", { status: 200 })) as typeof fetch;
  assert.equal(await alertMissingCentralKey("straitly", "missing", "m", ok, "https://hook", 1), "delivered");
  resetTeamsAlertsForTests();
});
