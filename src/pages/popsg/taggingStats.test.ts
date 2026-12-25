import { describe, expect, it } from "vitest";

import { parseTaggingStats } from "./taggingStats";

const good = {
  active_files: 10, pending: 1, running: 0, completed: 8, failed: 1, with_tags: 7, without_tags: 1,
  rule_version: "v1", last_completed_at: "2026-12-24T00:00:00Z",
};

describe("parseTaggingStats", () => {
  it("returns a good result", () => {
    expect(parseTaggingStats(good)).toEqual(good);
  });

  it("accepts a library that has not completed any tagging", () => {
    const empty = { ...good, rule_version: null, last_completed_at: null };
    expect(parseTaggingStats(empty)).toEqual(empty);
  });

  it.each([[undefined], [null], [[]], [{}], ["text"], [{ ...good, pending: "1" }]])("refuses the damaged result %j", (value) => {
    expect(() => parseTaggingStats(value)).toThrow("Tagging statistics");
  });
});
