import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Railway keeps the worker deployment settings", () => {
  const config = readFileSync(new URL("../.railway/railway.ts", import.meta.url), "utf8");
  assert.match(config, /branch:\s*"main"/);
  assert.match(config, /rootDirectory:\s*"\/apps\/worker"/);
  assert.match(config, /builder:\s*"DOCKERFILE"/);
  assert.match(config, /dockerfilePath:\s*"Dockerfile"/);
  assert.match(config, /watchPatterns:\s*\[\s*"\/apps\/worker\/\*\*"\s*,?\s*\]/);
  assert.match(config, /ipv6EgressEnabled:\s*true\b/);
  assert.match(config, /overlapSeconds:\s*0\b/);
  // A new worker must keep waiting for as long as the old one may still be saving.
  const drainingMs = Number(config.match(/drainingSeconds:\s*(\d+)/)?.[1]) * 1000;
  const handover = readFileSync(new URL("../apps/worker/src/worker-handover.ts", import.meta.url), "utf8");
  const limitMs = Number(handover.match(/HANDOVER_LIMIT_MS = (\d+) \* 60_000/)?.[1]) * 60_000;
  assert.ok(drainingMs >= 180_000 && limitMs > drainingMs, `drain ${drainingMs} ms, handover limit ${limitMs} ms`);
});
