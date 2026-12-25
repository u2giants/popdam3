import { afterEach, describe, expect, it, vi } from "vitest";
import { requiredEnv } from "./env.ts";

function stubSettings(values: Record<string, string | undefined>) {
  vi.stubGlobal("Deno", { env: { get: (name: string) => values[name] } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requiredEnv", () => {
  it("returns a present setting unchanged", () => {
    stubSettings({ SAMPLE_KEY: "  value with spaces  " });
    expect(requiredEnv("SAMPLE_KEY")).toBe("  value with spaces  ");
  });

  it("throws when the setting is missing", () => {
    stubSettings({});
    expect(() => requiredEnv("SAMPLE_KEY")).toThrow(new Error("Missing setting SAMPLE_KEY"));
  });

  it.each(["", "   ", "\t\n"])("throws when the setting is blank (%j)", (value) => {
    stubSettings({ SAMPLE_KEY: value });
    expect(() => requiredEnv("SAMPLE_KEY")).toThrow(new Error("Missing setting SAMPLE_KEY"));
  });

  it("names the setting in the message and never prints its value", () => {
    stubSettings({ SAMPLE_KEY: "   " });
    let message = "";
    try {
      requiredEnv("SAMPLE_KEY");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("SAMPLE_KEY");
    expect(message).toBe("Missing setting SAMPLE_KEY");
  });
});
