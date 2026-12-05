import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const config = readFileSync(new URL("../nginx.conf", import.meta.url), "utf8");

test("the mock host serves linked art with the same Spaces proxy settings", () => {
  const direct = config.match(/location \/spaces\/\s*\{([^}]+)\}/)?.[1];
  const mock = config.match(/location \/mockup\/spaces\/\s*\{([^}]+)\}/)?.[1];
  assert.match(direct, /proxy_pass https:\/\/popdam\.nyc3\.digitaloceanspaces\.com\/;/);
  const directives = block => block.split("\n").map(line => line.trim()).filter(line => line && !line.startsWith("#"));
  assert.ok(mock, "missing mock host proxy");
  assert.deepEqual(directives(mock), directives(direct));
});
