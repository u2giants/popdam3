import assert from "node:assert/strict";
import test from "node:test";
import { parseCrawlUpsertIds, parseCrawlSeenCount } from "../../supabase/functions/_shared/sg-crawl-replies.ts";

test("render queue accepts only a complete array of UUID rows", () => {
  const id = "01234567-89ab-cdef-0123-456789abcdef";
  assert.deepEqual(parseCrawlUpsertIds([]), []);
  assert.deepEqual(parseCrawlUpsertIds([{ id }]), [id]);
  for (const value of [null, { id }, [id], [{ id }, {}], [null], [{ id: "broken" }]]) {
    assert.equal(parseCrawlUpsertIds(value), null);
  }
});

test("completion accepts only nonnegative safe integer counts", () => {
  for (const value of [0, "0", 5, "5"]) assert.equal(parseCrawlSeenCount(value), Number(value));
  for (const value of [null, {}, [5], true, "", " ", "1.2", -1, 1.5, NaN, Infinity, "9007199254740992"]) {
    assert.equal(parseCrawlSeenCount(value), null);
  }
});
