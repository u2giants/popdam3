/**
 * Windows renderers act on `trigger_update` as an install (#1093), so only an
 * request explicitly applying to Windows renderers may set it. A check never does.
 */
export function shouldFlagWindowsRenderers(action: string, agentType: unknown): boolean {
  return action === "apply" && (agentType === "windows-render" || agentType === "all");
}
