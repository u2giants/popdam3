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

test("the rebuild leaves stray files out of the details of an existing group but keeps them in it", () => {
  const migrations = new URL("../shared-db/supabase/migrations/", import.meta.url);
  const definitions = new Map();
  for (const file of readdirSync(migrations).sort()) {
    if (file < "20261226164410" || !file.endsWith(".sql")) continue;
    const sql = readFileSync(new URL(file, migrations), "utf8");
    for (const [body, args] of sql.matchAll(/CREATE OR REPLACE FUNCTION public\.rebuild_style_groups_batch\(([^)]*)\)[\s\S]*?END;\s*\$\$;/gi)) {
      definitions.set(args.split(",").length, body);
    }
  }
  // Since popcre/shared-db#8417 the two-argument version calls the other, so one rule serves both.
  assert.match(definitions.get(2), /FROM public\.rebuild_style_groups_batch\(p_last_asset_id, p_batch_size, NULL(?:::timestamptz)?\)/i);
  const body = definitions.get(3);
  assert.match(
    body,
    /WHERE NOT gf\.is_stray\s+OR \(NOT EXISTS \(SELECT 1 FROM public\.style_groups sg WHERE sg\.sku = gf\.sku\)\s+AND NOT EXISTS \(SELECT 1 FROM group_files own WHERE own\.sku = gf\.sku AND NOT own\.is_stray\)\)/i,
  );
  assert.match(body, /batch_groups AS \([^)]+JOIN grouped_assets ga ON ga\.sku = sg\.sku/i);
});
