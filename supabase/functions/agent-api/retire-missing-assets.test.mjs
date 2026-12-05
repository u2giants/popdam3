import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The handler uses the real HTTP response helpers, but never starts Deno's listener.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./http-server.ts" && context.parentURL.endsWith("/_shared/http.ts")) {
      return { url: "data:text/javascript,export function serve(){throw Error()}", shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { handleRetireMissingAssets } = await import("./retire-missing-assets.ts");
hook.deregister();

function database(assets) {
  const tables = { assets, asset_checkouts: [], asset_path_history: [] };
  return {
    from(table) {
      let rows = tables[table];
      let update;
      const query = {
        select() {
          return query;
        },
        eq(key, value) {
          rows = rows.filter((row) => row[key] === value);
          return query;
        },
        neq(key, value) {
          rows = rows.filter((row) => row[key] !== value);
          return query;
        },
        is(key, value) {
          return query.eq(key, value);
        },
        in(key, values) {
          rows = rows.filter((row) => values.includes(row[key]));
          return query;
        },
        not(key, operator, list) {
          assert.equal(operator, "in");
          const excluded = list.slice(1, -1).split(",");
          rows = rows.filter((row) => !excluded.includes(row[key]));
          return query;
        },
        limit(count) {
          rows = rows.slice(0, count);
          return query;
        },
        update(values) {
          update = values;
          return query;
        },
        insert(values) {
          rows = values.map((v, i) => ({ ...v, id: String(i) }));
          return query;
        },
        then(resolve) {
          if (update) rows.forEach((row) => Object.assign(row, update));
          resolve({ data: rows, error: null });
        },
      };
      return query;
    },
  };
}

for (const [missing, hasSurvivor] of [[1, false], [2, false], [7, true]]) {
  test(`retiring ${missing} missing records, surviving copy present = ${hasSurvivor}`, async () => {
    const assets = Array.from({ length: missing + Number(hasSurvivor) }, (_, i) => ({
      id: String(i),
      filename: "art.psd",
      relative_path: `${i}/art.psd`,
      file_size: 123,
      quick_hash: "same",
      is_deleted: false,
      file_missing_at: null,
    }));
    const batch = assets.slice(0, missing);
    const response = await handleRetireMissingAssets({
      assets: batch.map((row) => ({ asset_id: row.id, confirmed_absent_path: row.relative_path })),
    }, database(assets));
    const result = await response.json();
    assert.equal(result.kept, hasSurvivor ? 0 : missing);
    assert.equal(result.retired, hasSurvivor ? missing : 0);
    for (const row of batch) {
      assert.equal(row.is_deleted, hasSurvivor);
      assert.equal(Boolean(row.file_missing_at), !hasSurvivor);
    }
    if (hasSurvivor) assert.equal(assets.at(-1).is_deleted, false);
  });
}
