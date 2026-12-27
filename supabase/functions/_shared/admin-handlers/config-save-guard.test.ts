import { describe, expect, it, vi } from "vitest";
import { refuseStaleConfigSave } from "./config-save-guard.ts";

const LOADED = "2026-12-24T10:00:00.123+00:00";
const LATER = "2026-12-24T11:00:00.456+00:00";

function database(rows: unknown[] | null, error: { message: string } | null = null) {
  const read = vi.fn(async () => ({ data: rows, error }));
  return { read, db: { from: () => ({ select: () => ({ in: read }) }) } };
}

const entries = { IMAGE_OUTPUT: { jpeg_quality: 90, preview_height: 1200 } };

describe("refuseStaleConfigSave", () => {
  it("allows a save when the setting is as it was loaded", async () => {
    const { db } = database([{ key: "IMAGE_OUTPUT", value: { jpeg_quality: 85 }, updated_at: LOADED }]);
    expect(await refuseStaleConfigSave(db, entries, { IMAGE_OUTPUT: LOADED })).toBeNull();
  });

  it("refuses a save when the setting changed after it was loaded", async () => {
    const { db } = database([{ key: "IMAGE_OUTPUT", value: { jpeg_quality: 70 }, updated_at: LATER }]);
    const refusal = await refuseStaleConfigSave(db, entries, { IMAGE_OUTPUT: LOADED });
    expect(refusal?.status).toBe(409);
    expect(refusal?.message).toContain("IMAGE_OUTPUT");
  });

  it("allows a first save of a setting that was never set", async () => {
    expect(await refuseStaleConfigSave(database([]).db, entries, { IMAGE_OUTPUT: null })).toBeNull();
  });

  it("refuses when someone set it first, and when it has since been removed", async () => {
    const setFirst = database([{ key: "IMAGE_OUTPUT", value: {}, updated_at: LATER }]);
    expect((await refuseStaleConfigSave(setFirst.db, entries, { IMAGE_OUTPUT: null }))?.status).toBe(409);
    expect((await refuseStaleConfigSave(database([]).db, entries, { IMAGE_OUTPUT: LOADED }))?.status).toBe(409);
  });

  it("refuses the whole save when only one of several settings changed", async () => {
    const { db } = database([
      { key: "A", value: 1, updated_at: LOADED },
      { key: "B", value: 1, updated_at: LATER },
    ]);
    const refusal = await refuseStaleConfigSave(db, { A: 2, B: 2 }, { A: LOADED, B: LOADED });
    expect(refusal).toMatchObject({ status: 409 });
    expect(refusal?.message).toContain("(B)");
  });

  it("refuses a stale timestamp even when the submitted value matches", async () => {
    const { db } = database([
      { key: "IMAGE_OUTPUT", value: { preview_height: 1200, jpeg_quality: 90 }, updated_at: LATER },
    ]);
    expect(await refuseStaleConfigSave(db, entries, { IMAGE_OUTPUT: LOADED })).toMatchObject({ status: 409 });
  });

  it("refuses a mixed save when the stale setting already holds the submitted value", async () => {
    const { db } = database([
      { key: "A", value: 1, updated_at: LOADED },
      { key: "B", value: 2, updated_at: LATER },
    ]);
    expect(await refuseStaleConfigSave(db, { A: 2, B: 2 }, { A: LOADED, B: LOADED })).toMatchObject({ status: 409 });
  });

  it("rejects incomplete timestamps before reading settings", async () => {
    const { db, read } = database([]);
    expect(await refuseStaleConfigSave(db, { A: 1, B: 2 }, { A: null })).toMatchObject({ status: 400 });
    expect(read).not.toHaveBeenCalled();
  });

  it("answers 500 when the current settings cannot be read", async () => {
    const { db } = database(null, { message: "connection reset" });
    expect(await refuseStaleConfigSave(db, entries, { IMAGE_OUTPUT: LOADED })).toMatchObject({ status: 500 });
  });

  it("does not check, or read, when the field is absent", async () => {
    const { db, read } = database([{ key: "IMAGE_OUTPUT", value: {}, updated_at: LATER }]);
    expect(await refuseStaleConfigSave(db, entries, undefined)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    ["text", "yesterday"],
    ["a list", [LOADED]],
    ["null", null],
    ["an empty object", {}],
    ["an unknown key", { SCAN_ROOTS: LOADED }],
    ["a time that is a number", { IMAGE_OUTPUT: 5 }],
  ])("answers 400, without reading, on %s", async (_name, expected) => {
    const { db, read } = database([]);
    expect(await refuseStaleConfigSave(db, entries, expected)).toMatchObject({ status: 400 });
    expect(read).not.toHaveBeenCalled();
  });
});
