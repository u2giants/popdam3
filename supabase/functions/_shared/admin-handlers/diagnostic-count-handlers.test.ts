import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requiredAuth } from "../admin-action-access.ts";
import { serviceClient } from "../service-client.ts";
import { handlePurgeOldAssetsPreview, handleRenderQueueTabCounts, handleStyleGroupHealthCounts } from "./diagnostic-count-handlers.ts";
import { handlePurgeOldAssets } from "./purge-handlers.ts";

vi.mock("../http.ts", () => ({
  json: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  err: (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status }),
}));
vi.mock("../service-client.ts", () => ({ serviceClient: vi.fn() }));

type Answer = { count?: number; data?: unknown[]; error?: string };
type Logged = { table: string; select: string; opts: string; filters: string[] };

/**
 * Fake query client. Each query is logged with its table, columns, options and
 * sorted filters, then answered by key. A query with no answer errors, so a
 * changed or dropped filter fails the handler (500) and the test with it.
 * `open` answers unknown queries with an empty success instead (used by the
 * purge run, which only needs its first batch query).
 */
function fakeDb(answers: Record<string, Answer>, opts: { rpc?: Answer; open?: boolean } = {}) {
  const log: Logged[] = [];
  const rpcCalls: { fn: string; args: { query_text?: string } }[] = [];
  const keyOf = (c: Logged) => [c.table, c.select, c.opts, ...c.filters].join(" | ");
  const db = {
    log,
    rpcCalls,
    from(table: string) {
      const c: Logged = { table, select: "", opts: "", filters: [] };
      const add = (text: string) => {
        c.filters.push(text);
        return b;
      };
      const b = {
        select(cols: string, o?: object) {
          c.select = cols;
          c.opts = JSON.stringify(o ?? {});
          return b;
        },
        eq: (col: string, v: unknown) => add(`eq ${col} ${JSON.stringify(v)}`),
        is: (col: string, v: unknown) => add(`is ${col} ${JSON.stringify(v)}`),
        lt: (col: string, v: unknown) => add(`lt ${col} ${JSON.stringify(v)}`),
        gte: (col: string, v: unknown) => add(`gte ${col} ${JSON.stringify(v)}`),
        in: (col: string, v: unknown[]) => add(`in ${col} ${JSON.stringify(v)}`),
        or: (expr: string) => add(`or ${expr}`),
        order: () => b,
        range: () => b,
        then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
          const key = keyOf({ ...c, filters: [...c.filters].sort() });
          log.push({ ...c, filters: [...c.filters].sort() });
          const a = answers[key] ?? (opts.open ? { count: 0, data: [] } : { error: `unexpected query: ${key}` });
          const res = a.error !== undefined
            ? { count: null, data: null, error: { message: a.error } }
            : { count: a.count ?? null, data: a.data ?? [], error: null };
          return Promise.resolve(res).then(resolve, reject);
        },
      };
      return b;
    },
    rpc(fn: string, args: { query_text?: string }) {
      rpcCalls.push({ fn, args });
      const a = opts.rpc ?? {};
      return Promise.resolve(a.error ? { data: null, error: { message: a.error } } : { data: a.data ?? [], error: null });
    },
  };
  return db;
}

function setDb(db: ReturnType<typeof fakeDb>) {
  vi.mocked(serviceClient).mockReturnValue(db as unknown as ReturnType<typeof serviceClient>);
}

const HEAD = `{"count":"exact","head":true}`;
const NOW = Date.parse("2026-12-24T12:00:00Z");
const SINCE = "2026-12-23T12:00:00.000Z";
const CUTOFF = "2026-06-30";

const STYLE_KEYS = {
  groups: `style_groups | id | ${HEAD}`,
  ungrouped: `assets | id | ${HEAD} | eq is_deleted false | is style_group_id null`,
  anomalous: `style_groups | id, assets!assets_style_group_id_fkey!inner(id) | ${HEAD} | eq assets.is_deleted false | or asset_count.is.null,asset_count.eq.0`,
  megaGroups: `style_groups | id | ${HEAD} | gte asset_count 50`,
};
const STYLE_HAPPY: Record<string, Answer> = {
  [STYLE_KEYS.groups]: { count: 10 },
  [STYLE_KEYS.ungrouped]: { count: 3 },
  [STYLE_KEYS.anomalous]: { count: 2 },
  [STYLE_KEYS.megaGroups]: { count: 1 },
};
const ORPHAN_HAPPY: Answer = { data: [{ count: 4 }] };

const RENDER_KEYS = {
  pending: `render_queue | id | ${HEAD} | in status ["pending","claimed"]`,
  completed: `render_queue | id | ${HEAD} | eq status "completed" | gte completed_at "${SINCE}"`,
  failed: `render_queue | id | ${HEAD} | eq status "failed" | gte completed_at "${SINCE}"`,
  total: `render_queue | id | ${HEAD}`,
};
const RENDER_HAPPY: Record<string, Answer> = {
  [RENDER_KEYS.pending]: { count: 5 },
  [RENDER_KEYS.completed]: { count: 6 },
  [RENDER_KEYS.failed]: { count: 7 },
  [RENDER_KEYS.total]: { count: 99 },
};

const PREVIEW_KEY = `assets | id | ${HEAD} | eq is_deleted false | lt modified_at "${CUTOFF}"`;

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(serviceClient).mockReset();
});

describe("style-group-health-counts", () => {
  it("runs each count with its exact filters and returns the numbers", async () => {
    const db = fakeDb(STYLE_HAPPY, { rpc: ORPHAN_HAPPY });
    setDb(db);
    const res = await handleStyleGroupHealthCounts();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, groups: 10, ungrouped: 3, anomalous: 2, orphaned: 4, megaGroups: 1 });
    expect(db.log.map((c) => [c.table, c.select, c.opts, ...c.filters].join(" | ")).sort())
      .toEqual([STYLE_KEYS.groups, STYLE_KEYS.ungrouped, STYLE_KEYS.anomalous, STYLE_KEYS.megaGroups].sort());
    expect(db.rpcCalls).toHaveLength(1);
    expect(db.rpcCalls[0].fn).toBe("execute_readonly_query");
    const sql = db.rpcCalls[0].args.query_text;
    expect(sql).toMatch(/^SELECT /);
    expect(sql).toContain("FROM public.assets WHERE style_group_id IS NULL AND is_deleted = false");
    expect(sql).toContain("FROM public.style_groups WHERE folder_path IS NOT NULL");
  });

  it("an error from any one count gives 500, never 0", async () => {
    for (const key of Object.keys(STYLE_HAPPY)) {
      setDb(fakeDb({ ...STYLE_HAPPY, [key]: { error: "boom" } }, { rpc: ORPHAN_HAPPY }));
      const res = await handleStyleGroupHealthCounts();
      expect(res.status, key).toBe(500);
      expect((await res.json()).error).toContain("boom");
    }
  });

  it("a failed count with a blank message still says what happened", async () => {
    setDb(fakeDb({ ...STYLE_HAPPY, [STYLE_KEYS.groups]: { error: "" } }, { rpc: ORPHAN_HAPPY }));
    const res = await handleStyleGroupHealthCounts();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("failed or timed out");
  });

  it("an orphaned query error gives 500", async () => {
    setDb(fakeDb(STYLE_HAPPY, { rpc: { error: "boom" } }));
    const res = await handleStyleGroupHealthCounts();
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("boom");
  });

  it("an orphaned result with no count gives 500, never 0", async () => {
    for (const data of [[], [{}], [{ count: null }]]) {
      setDb(fakeDb(STYLE_HAPPY, { rpc: { data } }));
      const res = await handleStyleGroupHealthCounts();
      expect(res.status, JSON.stringify(data)).toBe(500);
    }
  });
});

describe("render-queue-tab-counts", () => {
  it("runs each count with its exact filters and the 24-hour cutoff", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    const db = fakeDb(RENDER_HAPPY);
    setDb(db);
    const res = await handleRenderQueueTabCounts();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, pending: 5, completed_24h: 6, failed_24h: 7, total: 99 });
    expect(db.log.map((c) => [c.table, c.select, c.opts, ...c.filters].join(" | ")).sort())
      .toEqual(Object.values(RENDER_KEYS).sort());
  });

  it("an error from any one count gives 500, never 0", async () => {
    vi.spyOn(Date, "now").mockReturnValue(NOW);
    for (const key of Object.keys(RENDER_HAPPY)) {
      setDb(fakeDb({ ...RENDER_HAPPY, [key]: { error: "boom" } }));
      const res = await handleRenderQueueTabCounts();
      expect(res.status, key).toBe(500);
    }
  });
});

describe("purge-old-assets-preview", () => {
  it("counts with the same filters as the purge and returns the number", async () => {
    const db = fakeDb({ [PREVIEW_KEY]: { count: 12 } });
    setDb(db);
    const res = await handlePurgeOldAssetsPreview({ cutoff_date: CUTOFF });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, count: 12 });
    expect(db.log).toHaveLength(1);
    expect(db.log[0].filters).toEqual(["eq is_deleted false", `lt modified_at "${CUTOFF}"`].sort());
  });

  it("an error from the count gives 500, never 0", async () => {
    setDb(fakeDb({ [PREVIEW_KEY]: { error: "boom" } }));
    const res = await handlePurgeOldAssetsPreview({ cutoff_date: CUTOFF });
    expect(res.status).toBe(500);
  });

  it("purge preview rejects a non-date", async () => {
    const bad: unknown[] = [
      "2024-02-30",
      "2023-02-29",
      "2024-13-01",
      "2024-00-10",
      "2024-1-5",
      " 2024-06-30",
      "2024-06-30 ",
      "2024-06-30\n",
      "2024-06-30T00:00:00Z",
      "2024-06-30; extra text",
      "2024-06-30'",
      "'2024-06-30'",
      '2024-06-30"',
      "２０２４-06-30",
      "",
      20240630,
      null,
      undefined,
      ["2024-06-30"],
      { cutoff_date: "2024-06-30" },
    ];
    for (const value of bad) {
      vi.mocked(serviceClient).mockClear();
      const res = await handlePurgeOldAssetsPreview({ cutoff_date: value });
      expect(res.status, String(value)).toBe(400);
      expect((await res.json()).error).toBe("cutoff_date must be a date in YYYY-MM-DD form");
      expect(serviceClient).not.toHaveBeenCalled();
    }
    vi.mocked(serviceClient).mockClear();
    expect((await handlePurgeOldAssetsPreview({})).status).toBe(400);
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("accepts a real leap day", async () => {
    setDb(fakeDb({ [`assets | id | ${HEAD} | eq is_deleted false | lt modified_at "2024-02-29"`]: { count: 1 } }));
    expect((await handlePurgeOldAssetsPreview({ cutoff_date: "2024-02-29" })).status).toBe(200);
  });

  it("uses the same conditions as handlePurgeOldAssets", async () => {
    const preview = fakeDb({ [PREVIEW_KEY]: { count: 1 } });
    setDb(preview);
    await handlePurgeOldAssetsPreview({ cutoff_date: CUTOFF });

    const purge = fakeDb({}, { open: true });
    setDb(purge);
    const res = await handlePurgeOldAssets({ cutoff_date: CUTOFF });
    expect(res.status).toBe(200);

    const previewFilters = preview.log.filter((c) => c.table === "assets").map((c) => c.filters);
    const purgeFilters = purge.log.filter((c) => c.table === "assets").map((c) => c.filters);
    expect(purgeFilters).toHaveLength(1);
    expect(previewFilters).toEqual(purgeFilters);
    expect(purgeFilters[0]).toEqual(["eq is_deleted false", `lt modified_at "${CUTOFF}"`]);
  });
});

describe("diagnostic actions and screens", () => {
  it("diagnostic actions require admin", () => {
    expect(requiredAuth("style-group-health-counts")).toBe("admin");
    expect(requiredAuth("render-queue-tab-counts")).toBe("admin");
    expect(requiredAuth("purge-old-assets-preview")).toBe("admin");
  });

  it("the three screens no longer send run-query", () => {
    const screens = [
      "src/components/settings/diagnostics/StyleGroupsSection.tsx",
      "src/components/settings/windows-agent/RenderJobsTable.tsx",
      "src/components/settings/worker-management/ScanAndOutputSettings.tsx",
    ];
    const expectedAction = [
      '"style-group-health-counts"',
      '"render-queue-tab-counts"',
      '"purge-old-assets-preview"',
    ];
    screens.forEach((rel, i) => {
      const src = readFileSync(new URL(`../../../../${rel}`, import.meta.url), "utf8");
      expect(src, rel).not.toContain("run-query");
      expect(src, rel).toContain(expectedAction[i]);
    });
  });
});
