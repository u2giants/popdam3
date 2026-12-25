import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// The architecture guide once listed three functions that no longer existed and missed three that did (#2110).
it("lists exactly the edge functions that have a folder", () => {
  const guide = readFileSync("docs/architecture.md", "utf8").replace(/\r\n/g, "\n");
  const section = guide.split("\n## Key Edge Functions\n")[1]?.split("\n## ")[0] ?? "";
  const listed = [...section.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]);
  const folders = readdirSync("supabase/functions", { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "_shared")
    .map((entry) => entry.name);
  expect(listed.sort()).toEqual(folders.sort());
});
