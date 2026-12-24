/**
 * Authentication policy for admin-api actions.
 *
 * Keep this module dependency-free so the policy can be tested without the
 * edge-function runtime or a Supabase client.
 */

/**
 * Open to every PopDAM user, not only administrators. PopSG screens use none of
 * these, so each one requires PopDAM access (see dam-gate.ts, issue #2035).
 */
export const DAM_USER_ACTIONS: ReadonlySet<string> = new Set([
  "sync-group-tags",
  "refresh-group-metadata",
  "add-scoped-tag",
  "remove-scoped-tag",
  "review-scoped-tag",
  "fetch-thumbnail-by-url",
  // Library filter facets (licensors/properties + non-deleted asset counts).
  "get-filter-options",
  // Owner ruling (2026-11-10): "make find sibling files available to all users".
  "list-sibling-images",
  "get-sibling-scan-result",
  "get-sibling-scan-by-folder",
  "ingest-sibling-images",
]);

/** An action missing from the list is administrator only. */
export function requiredAuth(action: string): "dam" | "admin" {
  return DAM_USER_ACTIONS.has(action) ? "dam" : "admin";
}
