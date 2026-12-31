import { describe, expect, it, vi } from "vitest";
import * as admin from "./admin-utils";
import * as agent from "./validators";

// admin-utils imports service-client/http, which load a remote module Vitest cannot resolve; these mocks only let the admin path import.
vi.mock("./service-client.ts", () => ({ serviceClient: vi.fn() }));
vi.mock("./http.ts", () => ({ err: vi.fn(), json: vi.fn() }));

it("admin-utils re-exports the shared validator functions themselves", () => {
  expect(admin.requireString).toBe(agent.requireString);
  expect(admin.optionalString).toBe(agent.optionalString);
});

describe.each([{ name: "admin", validators: admin }, { name: "agent", validators: agent }])(
  "$name string validators",
  ({ validators }) => {
    it.each([{}, { value: undefined }, { value: 7 }, { value: "   " }])(
      "rejects a missing or invalid required value %j",
      (body) => {
        expect(() => validators.requireString(body, "value")).toThrow(/^Missing required string field: value$/);
      },
    );

    it.each([{}, { value: null }, { value: "   " }])("returns null for an absent or blank optional value %j", (body) => {
      expect(validators.optionalString(body, "value")).toBeNull();
    });

    it("rejects a non-string optional value with its existing error", () => {
      expect(() => validators.optionalString({ value: 7 }, "value")).toThrow(/^Field value must be a string$/);
    });

    it("trims valid required and optional strings", () => {
      const body = { value: "  example  " };
      expect(validators.requireString(body, "value")).toBe("example");
      expect(validators.optionalString(body, "value")).toBe("example");
    });

    it("backend-string-validators_case_1: missing key rejects required and returns null for optional", () => {
      expect(() => validators.requireString({}, "value")).toThrow(/^Missing required string field: value$/);
      expect(() => validators.requireString({ value: undefined }, "value")).toThrow(
        /^Missing required string field: value$/,
      );
      expect(validators.optionalString({}, "value")).toBeNull();
      expect(validators.optionalString({ value: undefined }, "value")).toBeNull();
    });

    it("backend-string-validators_case_2: non-string rejects required and optional with their existing errors", () => {
      expect(() => validators.requireString({ value: 7 }, "value")).toThrow(/^Missing required string field: value$/);
      expect(() => validators.optionalString({ value: 7 }, "value")).toThrow(/^Field value must be a string$/);
    });

    it("backend-string-validators_case_3: whitespace-only rejects required and returns null for optional", () => {
      expect(() => validators.requireString({ value: "   " }, "value")).toThrow(
        /^Missing required string field: value$/,
      );
      expect(validators.optionalString({ value: "   " }, "value")).toBeNull();
    });

    it('backend-string-validators_case_4: padded "  example  " trims both required and optional to "example"', () => {
      const body = { value: "  example  " };
      expect(validators.requireString(body, "value")).toBe("example");
      expect(validators.optionalString(body, "value")).toBe("example");
    });
  },
);

describe("agent requireExactString", () => {
  it("keeps surrounding whitespace (exact file names, #1233)", () => {
    expect(agent.requireExactString({ value: " x.ai" }, "value")).toBe(" x.ai");
    expect(agent.requireExactString({ value: "x.ai " }, "value")).toBe("x.ai ");
    expect(() => agent.requireExactString({ value: " " }, "value")).toThrow("Missing required string field");
  });

  it("rejects missing, empty and non-string values", () => {
    expect(() => agent.requireExactString({}, "value")).toThrow(/^Missing required string field: value$/);
    expect(() => agent.requireExactString({ value: "" }, "value")).toThrow(/^Missing required string field: value$/);
    expect(() => agent.requireExactString({ value: 7 }, "value")).toThrow(/^Missing required string field: value$/);
  });
});

describe("isAllowedThumbnailUrl", () => {
  const HOST = "popdam.nyc3.digitaloceanspaces.com";

  it.each([HOST, "popdam.nyc3.cdn.digitaloceanspaces.com"])("accepts item and scanned previews on %s", (host) => {
    expect(agent.isAllowedThumbnailUrl(`https://${host}/thumbnails/a.jpg`)).toBe(true);
    expect(agent.isAllowedThumbnailUrl(`https://${host}/siblings/0a1b2c3d4e5f6071.jpg`)).toBe(true);
  });

  it.each([
    ...["hires", "styleguides", "sg-thumbnails", "siblings-old", "Siblings", "other/siblings"].map((folder) => `https://${HOST}/${folder}/a.jpg`),
    `https://${HOST}/siblings`,
    `https://${HOST}/a.jpg`,
    `https://${HOST}/siblings/../hires/a.jpg`,
    `https://${HOST}/siblings/%2e%2e/hires/a.jpg`,
    `http://${HOST}/siblings/a.jpg`,
    "https://evil.invalid/siblings/a.jpg",
    `https://${HOST}.evil.invalid/siblings/a.jpg`,
    `https://${HOST}@evil.invalid/siblings/a.jpg`,
    "https://other.nyc3.digitaloceanspaces.com/siblings/a.jpg",
    "https://cdn.designflow.app/thumbnails/a.jpg",
    "not a url",
  ])("refuses %s", (url) => {
    expect(agent.isAllowedThumbnailUrl(url)).toBe(false);
  });
});
