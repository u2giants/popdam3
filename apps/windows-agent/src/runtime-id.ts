/**
 * What this machine runs on, as recorded by the installer (#2184). A self-update
 * replaces only the code, so the code must know when a release needs more than that.
 * The value is computed by scripts/windows-agent/runtime-id.mjs.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

export const UNKNOWN_RUNTIME = "unknown";

/**
 * Runtime of the release that introduced this check. Machines installed before it have
 * no record, so they may take only releases that still need exactly this runtime.
 * Never update this value: it describes the past.
 */
export const BASELINE_RUNTIME_ID = "ef13dfd05501e1196096fc2bdb6d7cc136358342f369984570a8e1753b7491f2";

/** Reads the installer's record. Missing, damaged or for another Node means unknown. */
export function readInstalledRuntimeId(
  file = path.join(path.dirname(process.execPath), "runtime.json"),
  nodeVersion = process.versions.node,
): string {
  try {
    const record = JSON.parse(readFileSync(file, "utf-8"));
    return typeof record.runtime_id === "string" && /^[0-9a-f]{64}$/.test(record.runtime_id) &&
        record.node_version === nodeVersion
      ? record.runtime_id
      : UNKNOWN_RUNTIME;
  } catch {
    return UNKNOWN_RUNTIME;
  }
}

/** True when a release needs a runtime this machine does not have. */
export function releaseNeedsInstaller(releaseRuntimeId: unknown, installedRuntimeId: string): boolean {
  if (typeof releaseRuntimeId !== "string" || releaseRuntimeId.trim() === "") return false; // older release
  const installed = installedRuntimeId === UNKNOWN_RUNTIME ? BASELINE_RUNTIME_ID : installedRuntimeId;
  return releaseRuntimeId.trim() !== installed;
}
