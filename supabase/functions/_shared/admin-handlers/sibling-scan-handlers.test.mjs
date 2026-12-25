import assert from "node:assert/strict";
import { before, beforeEach, describe, it, mock } from "node:test";

let state;
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
const err = (message, status = 400) => json({ ok: false, error: message }, status);

mock.module("../http.ts", { namedExports: { json, err } });
mock.module("../style-group-counts-refresh.ts", { namedExports: { refreshStyleGroupCounts: async () => ({ ok: true }) } });
mock.module("../service-client.ts", { namedExports: { serviceClient: () => makeDb() } });

function field(row, name) {
  if (name.startsWith("value->>")) return row.value?.[name.slice("value->>".length)];
  return row[name];
}
function makeDb() {
  return {
    from(table) {
      let operation = "select", payload, filters = [], orderBy = null, limit = null, one = false, selected = "";
      const builder = {
        select(columns = "") {
          selected = columns;
          return builder;
        },
        insert(value) {
          operation = "insert";
          payload = value;
          return builder;
        },
        update(value) {
          operation = "update";
          payload = value;
          return builder;
        },
        eq(column, value) {
          filters.push([column, value]);
          return builder;
        },
        in(column, values) {
          filters.push([column, values]);
          return builder;
        },
        like(column, value) {
          filters.push([`like:${column}`, value]);
          return builder;
        },
        order(column, options) {
          orderBy = { column, ascending: options.ascending };
          return builder;
        },
        limit(value) {
          limit = value;
          return builder;
        },
        maybeSingle() {
          one = true;
          return Promise.resolve(execute());
        },
        single() {
          one = true;
          return Promise.resolve(execute());
        },
        then(resolve, reject) {
          return Promise.resolve(execute()).then(resolve, reject);
        },
      };
      function sourceRows() {
        if (table === "style_groups") return state.groups.slice();
        if (table === "admin_config") return state.scans.slice();
        if (table === "assets") return state.assets.slice();
        throw new Error(`Unexpected table ${table}`);
      }
      function execute() {
        if (operation === "insert") {
          if (table === "admin_config") {
            if (state.scans.some((row) => row.key === payload.key)) return { data: null, error: { code: "23505", message: "duplicate key" } };
            state.scans.push({ key: payload.key, value: payload.value, updated_at: payload.updated_at });
            return { data: null, error: null };
          }
          const asset = { ...payload, id: payload.id ?? `asset-${state.nextAssetId++}` };
          state.assets.push(asset);
          return { data: one ? asset : null, error: null };
        }
        if (operation === "update") {
          for (const row of sourceRows().filter((row) => matches(row, filters))) Object.assign(row, payload);
          return { data: null, error: null };
        }
        let rows = sourceRows().filter((row) => matches(row, filters));
        if (orderBy) {
          const { column, ascending } = orderBy;
          rows.sort((a, b) => (ascending ? 1 : -1) * String(field(a, column) ?? "").localeCompare(String(field(b, column) ?? "")));
        }
        if (limit !== null) rows = rows.slice(0, limit);
        const projected = rows.map((row) => selected.includes("requested_at:value->>requested_at") ? { ...row, requested_at: row.value?.requested_at } : row);
        return { data: one ? (projected[0] ?? null) : projected, error: null };
      }
      function matches(row, checks) {
        return checks.every(([name, value]) => {
          if (name.startsWith("like:")) return String(field(row, name.slice(5)) ?? "").startsWith(String(value).replace(/%$/, ""));
          if (Array.isArray(value)) return value.map(String).includes(String(field(row, name)));
          return String(field(row, name)) === String(value);
        });
      }
      return builder;
    },
    rpc: async () => ({ error: null }),
  };
}

function freshState() {
  state = {
    groups: [
      { id: "g1", sku: "SKU-1", folder_path: "arts/group" },
      { id: "g2", sku: "SKU-2", folder_path: "arts/other" },
      { id: "g3", sku: "SKU-3", folder_path: "arts/third" },
      { id: "g4", sku: "SKU-4", folder_path: "arts/fourth" },
    ],
    scans: [],
    assets: [],
    nextAssetId: 1,
  };
}
function addScan(folderPath, images, status = "completed", extra = {}) {
  state.scans.push({
    key: `sibling_scan_request_${state.scans.length + 1}`,
    value: { folder_path: folderPath, status, images, ...extra },
    updated_at: new Date().toISOString(),
  });
}
async function result(res) {
  return { status: res.status, value: await res.json() };
}
async function expectError(res, status, text) {
  const value = await result(res);
  assert.equal(value.status, status);
  assert.equal(value.value.ok, false);
  if (text) assert.match(value.value.error, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  return value;
}
function ingestBody(path = "arts/group/one.jpg") {
  return { style_group_id: "g1", images: [{ relative_path: path, filename: "client-name.jpg" }] };
}

let handleIngestSiblingImages;
let handleListSiblingImages;
let queueSiblingScan;
const USER = "user-901";
before(async () => {
  ({ handleIngestSiblingImages, handleListSiblingImages, queueSiblingScan } = await import("./sibling-scan-handlers.ts"));
});
beforeEach(() => freshState());

describe("list-sibling-images safeguards", () => {
  it("list refuses a folder that is not the group's", async () => {
    await expectError(await handleListSiblingImages({ folder_path: "arts/other", style_group_id: "g1" }, USER), 400, "not this style group's folder");
    assert.equal(state.scans.length, 0);
  });
  it("list requires a real style group", async () => {
    await expectError(await handleListSiblingImages({ folder_path: "arts/group", style_group_id: "missing" }, USER), 404, "Style group not found");
    assert.equal(state.scans.length, 0);
  });
  it("list normalises and rejects parent segments", async () => {
    const accepted = await result(await handleListSiblingImages({ folder_path: "\\arts\\group\\", style_group_id: "g1" }, USER));
    assert.equal(accepted.status, 200);
    assert.equal(state.scans[0].value.folder_path, "arts/group");
    await expectError(await handleListSiblingImages({ folder_path: "../arts/group", style_group_id: "g1" }, USER), 400, "under the NAS root");
  });
  it("list throttles a user with three waiting scans", async () => {
    for (const [folder_path, style_group_id] of [["arts/group", "g1"], ["arts/other", "g2"], ["arts/third", "g3"]]) {
      assert.equal((await handleListSiblingImages({ folder_path, style_group_id }, USER)).status, 200);
    }
    await expectError(await handleListSiblingImages({ folder_path: "arts/fourth", style_group_id: "g4" }, USER), 429, "scans waiting");
    assert.equal(state.scans.length, 3);
  });
  it("bounds simultaneous requests from the same user", async () => {
    const responses = await Promise.all(state.groups.map((group) =>
      handleListSiblingImages({
        folder_path: group.folder_path,
        style_group_id: group.id,
      }, USER)
    ));
    assert.ok(state.scans.length > 0 && state.scans.length <= 3);
    assert.equal(responses.filter((response) => response.status === 200).length, state.scans.length);
    assert.ok(responses.every((response) => [200, 429].includes(response.status)));
  });
  it("allows cleanup to scan a stored asset folder without a group", async () => {
    const response = await queueSiblingScan(makeDb(), "arts/ungrouped", null);
    assert.equal(response.status, 200);
    assert.equal(state.scans[0].value.folder_path, "arts/ungrouped");
    assert.equal(state.scans[0].value.style_group_id, null);
  });
  it("cleanup replaces a cached failure while users still see it", async () => {
    addScan("arts/group", [], "failed");
    const userScan = await handleListSiblingImages({ folder_path: "arts/group", style_group_id: "g1" }, USER);
    assert.equal((await userScan.json()).status, "failed");
    const retry = await queueSiblingScan(makeDb(), "arts/group", "g1");
    assert.equal((await retry.json()).status, "pending");
    assert.equal(state.scans.length, 2);
  });
  it("list reuses a pending scan for the same folder", async () => {
    addScan("arts/group", [], "pending", { requested_by: "another-user" });
    const value = await result(await handleListSiblingImages({ folder_path: "arts/group", style_group_id: "g1" }, USER));
    assert.deepEqual(value.value, { ok: true, status: "pending", request_id: "1", images: [] });
    assert.equal(state.scans.length, 1);
  });
});

describe("ingest-sibling-images safeguards", () => {
  const scanned = { relative_path: "arts/group/one.jpg", filename: "one.jpg", file_size: 123, thumbnail_url: "https://cdn.designflow.app/thumbnails/one.jpg" };
  it("ingest refuses paths the scan did not find", async () => {
    addScan("arts/group", [scanned]);
    const value = await result(await handleIngestSiblingImages(ingestBody("arts/group/missing.jpg"), USER));
    assert.deepEqual(value.value.summary, { created: 0, linked: 0, errors: 1 });
    assert.match(value.value.results[0].error, /Not found in this group's folder scan/);
    assert.equal(state.assets.length, 0);
  });
  it("ingest never relinks an unscanned asset", async () => {
    addScan("arts/group", [scanned]);
    state.assets.push({ id: "asset-existing", relative_path: "arts/group/missing.jpg", style_group_id: "g2" });
    const value = await result(await handleIngestSiblingImages(ingestBody("arts/group/missing.jpg"), USER));
    assert.deepEqual(value.value.summary, { created: 0, linked: 0, errors: 1 });
    assert.equal(state.assets[0].style_group_id, "g2");
  });
  it("ingest uses the scan's file facts", async () => {
    addScan("arts/group", [scanned]);
    const value = await result(
      await handleIngestSiblingImages({
        style_group_id: "g1",
        images: [{ relative_path: scanned.relative_path, filename: "forged.exe", file_size: 999999, thumbnail_url: "https://evil.invalid/file" }],
      }, USER),
    );
    assert.deepEqual(value.value.summary, { created: 1, linked: 0, errors: 0 });
    assert.deepEqual({
      filename: state.assets[0].filename,
      file_size: state.assets[0].file_size,
      thumbnail_url: state.assets[0].thumbnail_url,
      style_group_id: state.assets[0].style_group_id,
    }, { filename: "one.jpg", file_size: 123, thumbnail_url: scanned.thumbnail_url, style_group_id: "g1" });
  });
  it("ingest requires a completed scan", async () => {
    await expectError(await handleIngestSiblingImages(ingestBody(), USER), 400, "Scan this folder first");
  });
  it("ingest enforces image count", async () => {
    for (const images of [[], "not-an-array", Array.from({ length: 51 }, (_, i) => ({ relative_path: `x/${i}.jpg` }))]) {
      const value = await result(await handleIngestSiblingImages({ style_group_id: "g1", images }, USER));
      assert.equal(value.status, 400);
      assert.equal(value.value.ok, false);
    }
    assert.equal(state.assets.length, 0);
  });
  it("ingest ignores scans of other folders", async () => {
    addScan("arts/other", [scanned]);
    await expectError(await handleIngestSiblingImages(ingestBody(), USER), 400, "Scan this folder first");
  });
  it("ingest links a scanned existing asset", async () => {
    addScan("arts/group", [scanned]);
    state.assets.push({ id: "asset-existing", relative_path: scanned.relative_path, style_group_id: "g2" });
    const value = await result(await handleIngestSiblingImages(ingestBody(), USER));
    assert.deepEqual(value.value.summary, { created: 0, linked: 1, errors: 0 });
    assert.deepEqual(value.value.results[0], { filename: "one.jpg", action: "linked", asset_id: "asset-existing" });
    assert.equal(state.assets[0].style_group_id, "g1");
  });
});
