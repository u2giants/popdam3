/**
 * Authentication policy for admin-api actions.
 *
 * Keep this module dependency-free so the policy can be tested without the
 * edge-function runtime or a Supabase client.
 */

const USER_ACCESSIBLE_ACTIONS = new Set([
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

export function requiredAuth(action: string): "user" | "admin" {
  return USER_ACCESSIBLE_ACTIONS.has(action) ? "user" : "admin";
}
