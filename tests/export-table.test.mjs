import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

let handler;
let countResult;
let ranges;
const shared = '../supabase/functions/_shared/';
mock.module(shared + 'http.ts', { exports: { corsServe: fn => { handler = fn; } } });
mock.module(shared + 'admin-auth.ts', { exports: { requireAdmin: async () => ({ ok: true }) } });
mock.module(shared + 'supabase-js.ts', { exports: { createClient: () => ({}) } });
mock.module(shared + 'export-tables.ts', { exports: {
  tableSource: () => ({ select: () => countResult }),
  orderedTableSource: () => ({
    range(start, end) {
      ranges.push([start, end]);
      return { data: [{ id: start }] };
    },
  }),
} });
globalThis.Deno = { env: { get: (name) => `test-${name}` } };
await import('../supabase/functions/export-table/index.ts');
const request = new Request('https://example.test/?table=assets&page_size=3');

test('count failure returns HTTP 500 with a JSON error', async () => {
  countResult = { count: null, error: { message: 'timeout' } };
  const response = await handler(request);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Count failed for assets: timeout' });
});

test('short chunks fill the requested CSV page without skipping rows', async () => {
  countResult = { count: 3 };
  ranges = [];
  const response = await handler(request);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '"id"\n0\n1\n2\n');
  assert.deepEqual(ranges, [[0, 2], [1, 2], [2, 2]]);
});
