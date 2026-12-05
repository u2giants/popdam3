import assert from "node:assert/strict";
import test from "node:test";
import { scanFolderPaths } from "../../src/lib/folder-guard-scan.ts";

function client(read) {
  return { from(table) {
    assert.equal(table, "assets");
    const filters = {};
    const query = { abortSignal(signal) { return read(filters, signal); } };
    for (const method of ["select", "eq", "like", "gte", "gt", "lt", "order", "limit"]) {
      query[method] = (...args) => { filters[method] = args; return query; };
    }
    return query;
  } };
}

test("scans all sixteen ranges with bounded concurrency and advances a full page", async () => {
  const starts = [];
  const boundary = i => i.toString(16) + "0000000-0000-0000-0000-000000000000";
  const page = Array.from({ length: 1000 }, (_, i) => ({
    id: boundary(5).slice(0, -4) + i.toString(16).padStart(4, "0"), relative_path: String(i),
  }));
  let active = 0, peak = 0;
  const paths = await scanFolderPaths(client(async q => {
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    assert.deepEqual(q.eq, ["is_deleted", false]);
    assert.deepEqual(q.like, ["relative_path", "a\\_b\\%c\\\\d/%"]);
    assert.deepEqual(q.order, ["id"]);
    assert.deepEqual(q.limit, [1000]);
    if (q.gt) {
      assert.deepEqual(q.gt, ["id", page.at(-1).id]);
      assert.deepEqual(q.lt, ["id", boundary(6)]);
      assert.equal(q.gte, undefined);
      return { data: [{ relative_path: "tail" }] };
    }
    const i = starts.length;
    assert.deepEqual(q.gte, ["id", boundary(i)]);
    assert.deepEqual(q.lt, i === 15 ? undefined : ["id", boundary(i + 1)]);
    starts.push(i);
    return { data: i === 5 ? page : [] };
  }), "a_b%c\\d");
  assert.equal(starts.length, 16);
  assert.equal(peak, 4);
  assert.deepEqual(paths, [...page.map(row => row.relative_path), "tail"]);
});

test("one failed read cancels its peers and skips queued ranges", async () => {
  let started = 0, cancelled = 0;
  await assert.rejects(scanFolderPaths(client((q, signal) => {
    if (++started === 1) return { error: { message: "read failed" } };
    return new Promise(resolve => signal.addEventListener("abort", () => {
      cancelled++;
      resolve({ error: { message: "cancelled" } });
    }));
  }), "root"), /read failed/);
  assert.equal(started, 4);
  assert.equal(cancelled, 3);
});
