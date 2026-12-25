export type WindowsRuntimeState = "match" | "mismatch" | "unknown";

/**
 * Compares the runtime the Windows agent reports with the runtime of the
 * published release. Node and packages are not replaced by a code self-update,
 * so a different runtime means the installer is needed.
 */
export function windowsRuntimeState(
  versionInfo: Record<string, unknown> | null | undefined,
  releaseRuntimeId: unknown,
): WindowsRuntimeState {
  if (versionInfo?.installer_needed === true) return "mismatch";
  const agentRuntimeId = versionInfo?.runtime_id;
  if (
    typeof agentRuntimeId !== "string" ||
    typeof releaseRuntimeId !== "string" ||
    agentRuntimeId.length === 0 ||
    releaseRuntimeId.length === 0 ||
    agentRuntimeId === "unknown"
  ) {
    return "unknown";
  }
  return agentRuntimeId === releaseRuntimeId ? "match" : "mismatch";
}
