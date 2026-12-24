import { describe, expect, it } from "vitest";
import { okOrThrow, rowOrThrow } from "./db-result.ts";

const failed = { data: null, error: { code: "57014", message: "Key (name)=(secret-row) is slow" } };

describe("rowOrThrow", () => {
  it("returns the row", () => {
    expect(rowOrThrow({ data: { id: 1 }, error: null }, "the job")).toEqual({ id: 1 });
  });

  it("returns null when there is no row", () => {
    expect(rowOrThrow({ data: null, error: null }, "the job")).toBeNull();
  });

  it("throws on an error, naming what was read and the code but no row contents", () => {
    expect(() => rowOrThrow(failed, "the job")).toThrow(/^Could not read the job \(database error 57014\)\.$/);
  });

  it("says so when the database did not answer", () => {
    expect(() => rowOrThrow({ data: null, error: { code: "" } }, "the job")).toThrow("Could not read the job (no answer from the database).");
  });
});

describe("okOrThrow", () => {
  it("returns the result of a write", () => {
    expect(okOrThrow({ error: null, count: 2 }, "the job").count).toBe(2);
  });

  it("throws on a write error", () => {
    expect(() => okOrThrow(failed, "the job")).toThrow(/^Could not save the job \(database error 57014\)\.$/);
  });
});
