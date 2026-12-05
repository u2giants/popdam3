import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { findPagedMoveCandidate } from "../supabase/functions/_shared/move-candidates.ts";
import { requireCanonicalRelativePath, requireExactString } from "../supabase/functions/_shared/validators.ts";

test("canonical paths retain disk spaces and exact names reject blanks", () => {
  assert.equal(requireCanonicalRelativePath({ path: " Decor\\a/x.ai " }, "path"), " Decor/a/x.ai ");
  assert.equal(requireExactString({ name: " x.ai " }, "name"), " x.ai ");
  assert.throws(() => requireExactString({ name: "   " }, "name"), /Missing required/);
});

test("same-hash matches on later pages count toward uniqueness", async () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ id: String(i), relative_path: "other/" + i }));
  const readPage = async after => {
    const start = after === undefined ? 0 : Number(after) + 1;
    return rows.slice(start, start + 25);
  };
  rows.push({ id: "100", relative_path: "x.ai " });
  assert.equal((await findPagedMoveCandidate("new/x.ai ", readPage))?.id, "100");
  rows[2].relative_path = "old/x.ai ";
  assert.equal(await findPagedMoveCandidate("new/x.ai ", readPage), null);
});

test("SKU lookup ignores padding on otherwise distinct disk names", async () => {
  mock.module("../supabase/functions/_shared/coldlion.ts", { exports: {
    ColdLionConfigError: class extends Error {},
    getColdLionItemInfo: async () => null,
    getMgLookup: async () => ({}),
  } });
  const { parseSku } = await import("../supabase/functions/_shared/sku-parser.ts");
  for (const name of ["PQE8QMVAV01 art.psd", "  PQE8QMVAV01 art.psd"]) {
    assert.equal((await parseSku(name))?.sku, "PQE8QMVAV01");
  }
});
