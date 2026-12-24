import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({ assets: [] as Row[], history: [] as Row[], checkouts: [] as Row[] }));

vi.mock("./http.ts", () => ({
  json: (body: unknown, status = 200) => new Response(JSON.stringify(body), { status }),
  err: (error: string, status = 400) => new Response(JSON.stringify({ ok: false, error }), { status }),
}));

/** In-memory tables: every filter is applied, so a wrong query gives a wrong result. */
vi.mock("./service-client.ts", () => ({
  serviceClient: () => ({
    from: (table: string) => {
      const rows = table === "assets" ? state.assets : table === "asset_path_history" ? state.history : state.checkouts;
      const filters: Array<(r: Row) => boolean> = [];
      let patch: Row | null = null;
      let inserted: Row[] | null = null;
      let cap = Infinity;
      const add = (f: (r: Row) => boolean) => {
        filters.push(f);
        return api;
      };
      const api: Row = {
        select: () => api,
        insert: (values: Row[]) => {
          inserted = values.map((v, i) => ({ ...v, id: `h${rows.length + i}` }));
          rows.push(...inserted);
          return api;
        },
        update: (p: Row) => {
          patch = p;
          return api;
        },
        eq: (c: string, v: unknown) => add((r) => r[c] === v),
        neq: (c: string, v: unknown) => add((r) => r[c] !== v),
        in: (c: string, v: unknown[]) => add((r) => v.includes(r[c])),
        is: (c: string, v: unknown) => add((r) => (r[c] ?? null) === v),
        not: (c: string, op: string, v: string | null) =>
          add((r) => op === "in" ? !(v ?? "").slice(1, -1).split(",").includes(String(r[c])) : (r[c] ?? null) !== v),
        limit: (n: number) => {
          cap = n;
          return api;
        },
        then: (resolve: (v: unknown) => unknown) => {
          const hits = inserted ?? rows.filter((r) => filters.every((f) => f(r))).slice(0, cap);
          if (patch) { for (const r of hits) Object.assign(r, patch); }
          return Promise.resolve({ data: hits.map((r) => ({ ...r })), error: null }).then(resolve);
        },
      };
      return api;
    },
  }),
}));

const file = (id: string, extra: Row = {}): Row => ({
  id,
  relative_path: `Decor/${id}/a.pdf`,
  filename: "a.pdf",
  file_size: 10,
  quick_hash: "h",
  is_deleted: false,
  ...extra,
});

async function retire(ids: string[], scanMissingIds?: string[]) {
  const { handleRetireMissingAssets } = await import("./retire-missing-handler.ts");
  const response = await handleRetireMissingAssets({
    scan_missing_ids: scanMissingIds,
    assets: ids.map((id) => ({ asset_id: id, confirmed_absent_path: `Decor/${id}/a.pdf` })),
  });
  return await response.json() as { retired: number; kept: number; flagged: number };
}
const live = () => state.assets.filter((a) => !a.is_deleted).map((a) => a.id);

describe("handleRetireMissingAssets (#1198, #1215)", () => {
  beforeEach(() => {
    state.assets = [];
    state.history = [];
    state.checkouts = [];
  });

  it("keeps and marks a record with no surviving copy", async () => {
    state.assets = [file("m1")];
    expect(await retire(["m1"])).toMatchObject({ retired: 0, kept: 1, flagged: 1 });
  });

  it("hides a record whose file lives at another path", async () => {
    state.assets = [file("m1"), file("s1")];
    expect(await retire(["m1"])).toMatchObject({ retired: 1, kept: 0 });
    expect(live()).toEqual(["s1"]);
  });

  it("keeps both copies when both files are gone in one batch", async () => {
    state.assets = [file("m1"), file("m2")];
    expect(await retire(["m1", "m2"])).toMatchObject({ retired: 0, kept: 2, flagged: 2 });
    expect(live()).toEqual(["m1", "m2"]);
  });

  it("keeps both missing records across separate batches of one scan", async () => {
    state.assets = [file("m1"), file("m2")];
    for (const id of ["m1", "m2"]) {
      expect(await retire([id], ["m1", "m2"])).toMatchObject({ retired: 0, kept: 1, flagged: 1 });
    }
    expect(live()).toEqual(["m1", "m2"]);
  });

  it("does not let missing copies crowd out a real survivor", async () => {
    const missing = ["m1", "m2", "m3", "m4", "m5", "m6", "m7"];
    state.assets = [...missing.map((id) => file(id)), file("s1")];
    expect(await retire(missing)).toMatchObject({ retired: 7, kept: 0 });
    expect(live()).toEqual(["s1"]);
  });

  it("a checked-out missing copy, a marked copy and different content prove nothing", async () => {
    state.assets = [
      file("m1", { content_sha256: "x" }),
      file("m2"),
      file("s1", { file_missing_at: "2026-11-20T00:00:00Z" }),
      file("s2", { content_sha256: "y" }),
    ];
    state.checkouts = [{ asset_id: "m2", checked_in_at: null }];
    expect(await retire(["m1", "m2"])).toMatchObject({ retired: 0, kept: 1 });
  });

  it("a record that moved since the check can still be the survivor", async () => {
    state.assets = [file("m1"), file("m2", { relative_path: "Decor/new/a.pdf" })];
    expect(await retire(["m1", "m2"])).toMatchObject({ retired: 1 });
    expect(live()).toEqual(["m2"]);
  });
});
