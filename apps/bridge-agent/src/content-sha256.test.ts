import assert from "node:assert/strict";
import { test } from "node:test";
import { contentHashForIngest } from "./content-sha256.js";

const hashed = { quick_hash: "qh-1", has_content_hash: true };
const cases = [
  { name: "a file with a stored full hash that Windows will render is not read", stored: hashed, deferred: true, reads: 0 },
  { name: "a file without a stored full hash is still read once", stored: { quick_hash: "qh-1" }, deferred: true, reads: 1 },
  { name: "a new file, or any file while the server sends no flag, is read", stored: undefined, deferred: true, reads: 1 },
  { name: "a file whose content differs from the record is read", stored: { ...hashed, quick_hash: "qh-0" }, deferred: true, reads: 1 },
  { name: "a file rendered here is read", stored: hashed, deferred: false, reads: 1 },
];

for (const { name, stored, deferred, reads } of cases) {
  test(name, async () => {
    const read: string[] = [];
    const field = await contentHashForIngest("/scan/a.ai", "qh-1", stored, deferred, async (path) => (read.push(path), "full-hash"));
    assert.equal(read.length, reads);
    // An absent field means "leave as stored"; null would erase the stored hash.
    assert.deepEqual(JSON.parse(JSON.stringify(field)), reads ? { content_sha256: "full-hash" } : {});
  });
}
