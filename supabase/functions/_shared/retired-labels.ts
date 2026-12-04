// Kept in sync with the separately deployed tagging worker by the taxonomy contract test.
export const RETIRED_LABEL =
  /do not use|\b(?:dnu|discontinued|logo)\b|no character likeness|no reportable elements|\(general\)|\bno likeness\b|\bwith likeness\b|general \(no name|film elements/i;

export function isLiveName(name: unknown, status: unknown): name is string {
  return typeof name === "string" && status !== "archived" && status !== "deleted" && !RETIRED_LABEL.test(name);
}
