import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { requiredAuth } from "../../supabase/functions/_shared/admin-action-access.ts";

// Issue #709: the library page calls get-filter-options for every signed-in
// user, so the action must not require the admin role. It only reads
// licensor/property names and non-deleted asset counts (data the library
// already shows), so it belongs in USER_ACCESSIBLE_ACTIONS.
const read = (path: string) => readFileSync(path, "utf8");

it("get-filter-options is open to any authenticated user, not admin-only", () => {
  expect(requiredAuth("get-filter-options")).toBe("user");
});

it("get-filter-options handler reads only public facet data", () => {
  const handler = read("supabase/functions/_shared/admin-handlers/agent-handlers.ts");
  const fn = handler.slice(
    handler.indexOf("export async function handleGetFilterOptions"),
    handler.indexOf("export async function", handler.indexOf("export async function handleGetFilterOptions") + 10),
  );
  expect(fn).toContain('rpc("get_dam_asset_taxonomy_counts")');
  expect(fn).not.toContain("admin_config");
  expect(fn).not.toContain("user_roles");
  expect(fn).not.toContain("auth.users");
});

it("find sibling files is open to any authenticated user", () => {
  for (const a of ["list-sibling-images", "get-sibling-scan-result", "get-sibling-scan-by-folder", "ingest-sibling-images"]) {
    expect(requiredAuth(a)).toBe("user");
  }
  expect(requiredAuth("purge-old-assets")).toBe("admin");
  expect(requiredAuth("unknown-action")).toBe("admin");
});
