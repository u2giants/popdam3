import { describe, expect, it } from "vitest";
import { type CharacterUsageRow, planCharacterStats, rebuildCharacterStats } from "./character-stats.ts";

const row = (core_character_id: string, usage_count: number, is_priority: boolean) => ({
  core_character_id,
  usage_count,
  is_priority,
});

describe("planCharacterStats (#1095, #1301)", () => {
  it("computes counts, priorities, zeroes stale rows and adds new characters", () => {
    const { changed, priorityCount } = planCharacterStats(
      [row("a", 0, false), row("b", 9, true), row("c", 5, true)],
      new Map([["a", 4], ["c", 5], ["d", 1]]),
      3,
    );
    expect(priorityCount).toBe(2);
    expect(changed).toEqual([row("a", 4, true), row("b", 0, false), row("d", 1, false)]);
  });
});

type Fail = "links" | "usage" | "publish";

/** PostgREST-shaped fake: honours range() so paging is exercised. */
function fakeDb(links: string[], usage: CharacterUsageRow[], fail?: Fail) {
  const published: unknown[] = [];
  const table = (rows: unknown[], failed: boolean) => {
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      range: (from: number, to: number) =>
        Promise.resolve(
          failed ? { data: null, error: { message: "read failed" } } : { data: rows.slice(from, to + 1), error: null },
        ),
    };
    return q;
  };
  const db = {
    from: (name: string) => {
      expect(name).toBe("asset_characters");
      return table(links.map((character_id) => ({ character_id })), fail === "links");
    },
    schema: (name: string) => {
      expect(name).toBe("api");
      return {
        from: (view: string) => {
          expect(view).toBe("dam_character_usage");
          return table(usage, fail === "usage");
        },
        rpc: (fn: string, args: { p_rows: unknown }) => {
          expect(fn).toBe("dam_publish_character_usage");
          published.push(args.p_rows);
          return Promise.resolve({ error: fail === "publish" ? { message: "denied" } : null });
        },
      };
    },
  };
  return { db, published };
}

describe("rebuildCharacterStats (#1313)", () => {
  it("counts links across pages and publishes the planned rows in one call", async () => {
    const { db, published } = fakeDb([...Array(1500).fill("a"), "b"], [row("a", 1, false), row("z", 4, true)]);
    expect(await rebuildCharacterStats(db, 3)).toEqual({ total: 2, priorityCount: 1 });
    expect(published).toEqual([[row("a", 1500, true), row("z", 0, false), row("b", 1, false)]]);
  });

  it("compares published rows past the first page and makes no call when nothing changed", async () => {
    const usage = Array.from({ length: 1001 }, (_, i) => row(`c${i}`, i === 1000 ? 1 : 0, false));
    const { db, published } = fakeDb(["c1000"], usage);
    await rebuildCharacterStats(db, 3);
    expect(published).toEqual([]);
  });

  it.each(["links", "usage"] as const)("writes nothing when the %s read fails", async (fail) => {
    const { db, published } = fakeDb(["a"], [], fail);
    await expect(rebuildCharacterStats(db, 3)).rejects.toThrow("read failed");
    expect(published).toEqual([]);
  });

  it("reports a failed publish", async () => {
    const { db } = fakeDb(["a"], [], "publish");
    await expect(rebuildCharacterStats(db, 3)).rejects.toThrow("character stats publish failed: denied");
  });
});
