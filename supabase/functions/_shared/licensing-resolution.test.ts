import { describe, expect, it, vi } from "vitest";
import { FailingDb } from "./failing-db-harness.ts";
import { type LicensingMaps, loadAuthoritativeLicensingMaps, resolveAuthoritativeLicensing } from "./licensing-resolution.ts";

const parsed = (sku: string) => ({ sku, division_code: "CW001" }) as never;
const maps = (erp: { licensor_code: string | null; property_code: string | null }): LicensingMaps => ({
  erpByStyleAndDivision: new Map([["CW001|SKU1", { division_code: "CW001", ...erp }]]),
  erpByStyle: new Map([["SKU1", { division_code: "CW001", ...erp }]]),
  licensorsBySourceId: new Map(),
  propertiesBySourceId: new Map(),
  licensorsByCode: new Map([["MV", { id: "marvel", name: "MARVEL" }]]),
  propertiesByLicensorAndCode: new Map([["marvel|SP", { id: "spidey", name: "SPIDER MAN" }]]),
});

describe("resolveAuthoritativeLicensing", () => {
  it("resolves licensor and property from taxonomy codes when the curated source map has no entry", async () => {
    const r = await resolveAuthoritativeLicensing(null as never, false, parsed("SKU1"), maps({ licensor_code: "MV", property_code: "SP" }));
    expect(r).toMatchObject({ is_licensed: true, licensor_id: "marvel", property_id: "spidey", property_name: "SPIDER MAN" });
  });

  it("lets ERP mark an item unlicensed even when the folder says licensed", async () => {
    const r = await resolveAuthoritativeLicensing(null as never, true, parsed("SKU1"), maps({ licensor_code: null, property_code: null }));
    expect(r).toMatchObject({ is_licensed: false, licensor_id: null, unresolved_licensor: false });
  });

  it("falls back to the folder rule only when ERP lacks the item", async () => {
    const r = await resolveAuthoritativeLicensing(null as never, false, parsed("OTHER"), maps({ licensor_code: "MV", property_code: "SP" }));
    expect(r.is_licensed ?? null).toBeNull();
    expect(r.licensor_id).toBeNull();
  });

  it("matches by style number alone when the parsed division is wrong", async () => {
    const wrongDivision = { sku: "SKU1", division_code: "EH001" } as never;
    const r = await resolveAuthoritativeLicensing(null as never, true, wrongDivision, maps({ licensor_code: "MV", property_code: "SP" }));
    expect(r).toMatchObject({ is_licensed: true, licensor_id: "marvel", property_id: "spidey" });
  });

  it("marks an ERP item outside the licensed divisions as unlicensed, not unresolved", async () => {
    const m = maps({ licensor_code: "MV", property_code: "SP" });
    m.erpByStyleAndDivision = new Map([["EH001|SKU1", { division_code: "EH001", licensor_code: "MV", property_code: "SP" }]]);
    m.erpByStyle = new Map([["SKU1", { division_code: "EH001", licensor_code: "MV", property_code: "SP" }]]);
    const r = await resolveAuthoritativeLicensing(null as never, true, parsed("SKU1"), m);
    expect(r).toMatchObject({ is_licensed: false, licensor_id: null, unresolved_licensor: false });
  });

  // ColdLion sends MV with a Disney-owned property code, so the mirror answers DY (#2175).
  describe("when ColdLion's licensor and property codes name different licensors", () => {
    const erp = { division_code: "CW001", licensor_code: "DY", property_code: "DYP", mg05_code: "MV" };
    const conflictMaps = (overrides = {}): LicensingMaps => ({
      erpByStyleAndDivision: new Map([["CW001|SKU1", { ...erp, ...overrides }]]),
      erpByStyle: new Map(),
      licensorsBySourceId: new Map(),
      propertiesBySourceId: new Map(),
      licensorsByCode: new Map([["MV", { id: "marvel", name: "MARVEL" }], ["DY", { id: "disney", name: "DISNEY" }]]),
      propertiesByLicensorAndCode: new Map([["disney|DYP", { id: "dplus", name: "Disney Plus" }]]),
    });
    /** Tables keyed by name; filters are honoured, so a wrong lookup finds nothing. */
    const fakeDb = (tables: Record<string, Record<string, unknown>[]>, error: { message: string } | null = null) => {
      const from = (table: string) => {
        let rows = tables[table] ?? [];
        const query = {
          select: () => query,
          eq: (column: string, value: unknown) => {
            rows = rows.filter((row) => row[column] === value);
            return query;
          },
          limit: () => query,
          maybeSingle: () => Promise.resolve({ data: error ? null : rows[0] ?? null, error }),
          then: (done: (result: unknown) => unknown) => Promise.resolve({ data: rows, error }).then(done),
        };
        return query;
      };
      return { from, schema: () => ({ from }) } as never;
    };
    const marvelProduct = {
      sku: "SKU1",
      licensor_id: "marvel",
      licensor_code: "MV",
      licensor_name: "MARVEL",
      property_id: "xmen",
      property_code: "XM",
      property_name: "X-Men Classic",
    };
    const marvelProperty = { id: "xmen", licensor_id: "marvel", code: "XM", name: "X-Men Classic" };
    const kept = { is_licensed: true, licensor_id: "marvel", property_id: "xmen", property_name: "X-Men Classic", unresolved_property: false };

    it("keeps a product corrected to the licensor code's licensor", async () => {
      const db = fakeDb({ style_groups: [marvelProduct], property: [marvelProperty] });
      const r = await resolveAuthoritativeLicensing(db, true, parsed("SKU1"), conflictMaps());
      expect(r).toMatchObject(kept);
    });

    it("keeps it on a re-scan using the single-item lookup", async () => {
      const db = fakeDb({
        style_groups: [marvelProduct],
        plm_item_list: [{ style_number: "SKU1", ...erp }],
        licensor: [{ id: "marvel", code: "MV", name: "MARVEL" }, { id: "disney", code: "DY", name: "DISNEY" }],
        property: [marvelProperty, { id: "dplus", licensor_id: "disney", code: "DYP", name: "Disney Plus" }],
      });
      expect(await resolveAuthoritativeLicensing(db, true, parsed("SKU1"))).toMatchObject(kept);
    });

    it.each([
      ["the product is new", []],
      ["the product already has the property's licensor", [{ ...marvelProduct, licensor_id: "disney" }]],
      ["the product has some third licensor", [{ ...marvelProduct, licensor_id: "warner" }]],
      ["only another product was corrected", [{ ...marvelProduct, sku: "SKU2" }]],
    ])("uses the ERP answer when %s", async (_case, style_groups) => {
      const r = await resolveAuthoritativeLicensing(fakeDb({ style_groups }), true, parsed("SKU1"), conflictMaps());
      expect(r).toMatchObject({ licensor_id: "disney", property_id: "dplus" });
    });

    it("lets ERP overwrite the product once its two codes agree", async () => {
      const r = await resolveAuthoritativeLicensing(
        fakeDb({ style_groups: [marvelProduct] }),
        true,
        parsed("SKU1"),
        conflictMaps({ mg05_code: "DY" }),
      );
      expect(r).toMatchObject({ licensor_id: "disney", property_id: "dplus" });
    });

    it("stops when the product cannot be read, instead of overwriting it", async () => {
      await expect(resolveAuthoritativeLicensing(fakeDb({}, { message: "down" }), true, parsed("SKU1"), conflictMaps()))
        .rejects.toThrow("Product licensing lookup failed: down");
    });
  });
});

describe("single-ingest licensing cache", () => {
  function setup(...items: Record<string, unknown>[]) {
    const db = new FailingDb({ plm_item_list: items });
    const read = vi.spyOn(db.client, "schema");
    const resolve = (isLicensed: boolean, item: ReturnType<typeof parsed>, batch?: LicensingMaps) =>
      resolveAuthoritativeLicensing(db.client as never, isLicensed, item, batch);
    return { db, read, resolve };
  }

  const unlicensedItem = (style_number: string, division_code = "CW001") => ({ style_number, division_code, licensor_code: null });

  it("reuses a successful lookup and returns independent copies", async () => {
    const { read, resolve } = setup(unlicensedItem("CACHE-COPY"));
    const item = parsed("CACHE-COPY");
    const first = await resolve(true, item);
    expect(first.is_licensed).toBe(false);
    first.is_licensed = true;
    const second = await resolve(true, item);
    expect(second.is_licensed).toBe(false);
    second.is_licensed = true;
    expect((await resolve(true, item)).is_licensed).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("looks up the same style again for another division", async () => {
    const style = "CACHE-DIVISION";
    const { read, resolve } = setup(unlicensedItem(style), {
      ...unlicensedItem(style, "SP001"),
      licensor_code: "TEST",
    });
    expect((await resolve(true, parsed(style))).is_licensed).toBe(false);
    const licensed = await resolve(false, { sku: style, division_code: "SP001" } as never);
    expect(licensed).toMatchObject({ is_licensed: true, licensor_code: "TEST" });
    expect(read.mock.calls.filter(([schema]) => schema === "api")).toHaveLength(2);
  });

  it("reports a database failure and retries the lookup", async () => {
    const { db, read, resolve } = setup(unlicensedItem("CACHE-RETRY"));
    const item = parsed("CACHE-RETRY");
    db.fail("select", "plm_item_list");
    await expect(resolve(true, item)).rejects.toThrow("Authoritative ColdLion item lookup failed");
    db.recover();
    expect((await resolve(true, item)).is_licensed).toBe(false);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("refetches after 60 seconds", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(100_000);
    try {
      const { read, resolve } = setup(unlicensedItem("CACHE-TTL"));
      const item = parsed("CACHE-TTL");
      await resolve(true, item);
      clock.mockReturnValue(159_999);
      await resolve(true, item);
      expect(read).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(160_001);
      await resolve(true, item);
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("can remember a missing item without sharing the folder's answer", async () => {
    const { read, resolve } = setup();
    const item = parsed("CACHE-MISSING");
    expect(await resolve(true, item)).toMatchObject({ reason: "sku_not_in_coldlion_item_mirror", unresolved_licensor: true });
    expect(await resolve(false, item)).toMatchObject({ reason: null, unresolved_licensor: false });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("ignores the ingest cache when batch maps are supplied and leaves the cached answer intact", async () => {
    const style = "CACHE-MAPS";
    const { read, resolve } = setup(unlicensedItem(style));
    const item = parsed(style);
    expect((await resolve(true, item)).is_licensed).toBe(false);
    const batch = maps({ licensor_code: null, property_code: null });
    expect(await resolve(true, item, batch)).toMatchObject({ reason: "sku_not_in_coldlion_item_mirror" });
    expect((await resolve(true, item)).is_licensed).toBe(false);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("evicts the oldest answer when more than 2,000 styles are read", async () => {
    const { read, resolve } = setup();
    for (let i = 0; i <= 2_000; i++) await resolve(false, parsed(`CACHE-LIMIT-${i}`));
    expect(read).toHaveBeenCalledTimes(4_002);
    await resolve(false, parsed("CACHE-LIMIT-1"));
    expect(read).toHaveBeenCalledTimes(4_002);
    await resolve(false, parsed("CACHE-LIMIT-0"));
    expect(read).toHaveBeenCalledTimes(4_004);
  });
});

describe("ColdLion items that are not current", () => {
  const row = (division_code: string, is_current: boolean) => ({
    style_number: "SKU1",
    division_code,
    licensor_code: "MV",
    property_code: "SP",
    mg05_code: null,
    is_current,
  });
  const load = (items: unknown[]) => {
    const from = (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        then: (done: (result: unknown) => unknown) => Promise.resolve({ data: table === "plm_item_list" ? items : [], error: null }).then(done),
      };
      return query;
    };
    return loadAuthoritativeLicensingMaps({ schema: () => ({ from }) } as never, ["SKU1"]);
  };

  it("gives the current row when the item is listed twice", async () => {
    const maps = await load([row("CW001", false), row("SP001", true)]);
    expect([...maps.erpByStyleAndDivision.keys()]).toEqual(["SP001|SKU1"]);
    expect(maps.erpByStyle.get("SKU1")).toMatchObject({ division_code: "SP001" });
  });

  it("keeps the only row there is, so a re-scan does not blank the file", async () => {
    const maps = await load([row("CW001", false)]);
    expect(maps.erpByStyle.get("SKU1")).toMatchObject({ division_code: "CW001" });
  });
});
