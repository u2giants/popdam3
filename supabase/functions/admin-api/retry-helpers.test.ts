import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = () => readFileSync(new URL("./index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("admin-api retry helper ownership", () => {
  it("admin-api defines no local withRetry or isTransientError", () => {
    const source = read();
    expect(source).not.toMatch(/(?:function|const)\s+(?:withRetry|isTransientError)\b/);
    expect(source.match(/\bisTransientError\b/g) ?? []).toHaveLength(0);
  });

  it("admin-api imports withRetry from _shared/admin-utils.ts", () => {
    expect(read()).toMatch(/import\s*\{[^}]*\bwithRetry\b[^}]*\}\s*from\s*["']\.\.\/_shared\/admin-utils\.ts["']/);
  });
});
