/** Reads the dates of a file, including the Windows creation date. */

import { stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { logger } from "./common/logger.js";

const execFileAsync = promisify(execFile);

// ── Captured timestamp bundle ───────────────────────────────────

export interface CapturedTimestamps {
  atime: Date;
  mtime: Date;
  /** Windows CreationTime (birthtime from stat, or from PowerShell). null if unavailable. */
  creationTime: Date | null;
  /** Whether creationTime was read from PowerShell (authoritative on Windows) */
  creationTimeSource: "powershell" | "stat" | "unavailable";
}

// ── Capture ─────────────────────────────────────────────────────

/**
 * Read a file's timestamps.
 * On Windows, uses PowerShell to get authoritative CreationTimeUtc.
 */
export async function captureTimestamps(
  filePath: string,
  jobId?: string,
): Promise<CapturedTimestamps> {
  const s = await stat(filePath);
  const atime = s.atime;
  const mtime = s.mtime;

  // Try PowerShell for authoritative Windows CreationTime
  let creationTime: Date | null = null;
  let creationTimeSource: CapturedTimestamps["creationTimeSource"] = "unavailable";

  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync("powershell.exe", [
        "-NoProfile", "-NonInteractive", "-Command",
        `(Get-Item -LiteralPath '${filePath.replace(/'/g, "''")}').CreationTimeUtc.ToString('o')`,
      ], { timeout: 10_000 });

      const parsed = new Date(stdout.trim());
      if (!isNaN(parsed.getTime()) && parsed.getFullYear() > 1970) {
        creationTime = parsed;
        creationTimeSource = "powershell";
      }
    } catch (e) {
      logger.debug("PowerShell CreationTime read failed, falling back to stat", {
        filePath, jobId, error: (e as Error).message,
      });
    }
  }

  // Fallback to stat birthtime
  if (!creationTime && s.birthtime && s.birthtime.getFullYear() > 1970) {
    creationTime = s.birthtime;
    creationTimeSource = "stat";
  }

  logger.debug("Timestamps captured", {
    jobId,
    filePath,
    atime: atime.toISOString(),
    mtime: mtime.toISOString(),
    creationTime: creationTime?.toISOString() ?? null,
    creationTimeSource,
  });

  return { atime, mtime, creationTime, creationTimeSource };
}
