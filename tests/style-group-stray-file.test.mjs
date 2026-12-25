import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { assignStyleGroup, isStrayFile } from "../supabase/functions/_shared/style-group-assignment.ts";

test("a copied mockup arriving first creates only the folder's identity and joins it", async () => {
  const sku = "ABC1234";
  const folder_path = "Decor/ABC1234";
  const writes = [];
  const db = { from(table) {
    return {
      upsert(row) { writes.push([table, row]); return this; },
      select() { return this; },
      maybeSingle() { return { data: { id: "new-group" } }; },
      update(row) { writes.push([table, row]); return this; },
      eq() { return this; },
      or() { return { error: null }; },
    };
  } };
  await assignStyleGroup(db, {
    assetId: "mockup", sku, existingGroup: null, strayFile: isStrayFile("XYZ9876", sku),
    groupFields: { sku, folder_path, is_licensed: true, licensor_id: "other", property_id: "other", mg01_code: "XX" },
  });
  assert.deepEqual(writes, [
    ["style_groups", { sku, folder_path }],
    ["assets", { style_group_id: "new-group" }],
  ]);
});

test("both rebuild definitions exclude stray representatives for existing groups but retain membership", () => {
  const migrations = new URL("../shared-db/supabase/migrations/", import.meta.url);
  const definitions = new Map();
  for (const file of readdirSync(migrations).sort()) {
    if (file < "20261226164410" || !file.endsWith(".sql")) continue;
    const sql = readFileSync(new URL(file, migrations), "utf8");
    for (const [body, args] of sql.matchAll(/CREATE OR REPLACE FUNCTION public\.rebuild_style_groups_batch\(([^)]*)\)[\s\S]*?END;\s*\$\$;/gi)) {
      definitions.set(args.split(",").length, body);
    }
  }
  for (const arity of [2, 3]) {
    const body = definitions.get(arity);
    assert.match(body, /WHERE NOT ga\.is_stray\s+OR NOT EXISTS \(SELECT 1 FROM public\.style_groups sg WHERE sg\.sku = ga\.sku\)\s+ORDER BY sku, is_stray, id/i);
    assert.match(body, /batch_groups AS \([^)]+JOIN grouped_assets ga ON ga\.sku = sg\.sku/i);
  }
});
