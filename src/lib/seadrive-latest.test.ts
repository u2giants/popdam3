import { describe, expect, it } from "vitest";

import { parseSeaDriveLatest } from "./seadrive-latest";

describe("parseSeaDriveLatest", () => {
  it("returns the version and links of a good value", () => {
    expect(parseSeaDriveLatest({
      version: "3.0.1",
      mac_url: "https://example.com/seadrive.pkg",
      win_url: "https://example.com/seadrive.msi",
      mirrored: true,
    })).toEqual({
      version: "3.0.1",
      mac_url: "https://example.com/seadrive.pkg",
      win_url: "https://example.com/seadrive.msi",
    });
  });

  it.each([[undefined], [null], [{}], [""], [[]]])("returns nothing for the empty value %j", (value) => {
    expect(parseSeaDriveLatest(value)).toBeNull();
  });

  it.each([["3.0.1"], [42], [["3.0.1"]], [{ version: 3 }], [{ mac_url: "https://example.com/a" }]])(
    "returns nothing for the damaged value %j",
    (value) => {
      expect(parseSeaDriveLatest(value)).toBeNull();
    },
  );

  it("drops only the damaged link, so that button uses the standard download", () => {
    expect(parseSeaDriveLatest({ version: "3.0.1", mac_url: 7, win_url: "https://example.com/seadrive.msi" })).toEqual({
      version: "3.0.1",
      mac_url: null,
      win_url: "https://example.com/seadrive.msi",
    });
  });
});
