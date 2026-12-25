import assert from "node:assert/strict";
import { test } from "node:test";
import { contentHashForIngest } from "./content-sha256.js";

const cases = [
  { name: "an unchanged file that Windows will render is not read", unchanged: true, deferred: true, reads: 0 },
  { name: "a new or changed file is read", unchanged: false, deferred: true, reads: 1 },
  { name: "an unchanged file rendered here is read", unchanged: true, deferred: false, reads: 1 },
];

for (const { name, unchanged, deferred, reads } of cases) {
  test(name, async () => {
    const read: string[] = [];
    const field = await contentHashForIngest("/scan/a.ai", { unchanged, deferred }, async (path) => (read.push(path), "full-hash"));
    assert.equal(read.length, reads);
    // An absent field means "leave as stored"; null would erase the stored hash.
    assert.deepEqual(JSON.parse(JSON.stringify(field)), reads ? { content_sha256: "full-hash" } : {});
  });
}
