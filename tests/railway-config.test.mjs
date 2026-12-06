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
});
