import { maintenancePausesClaims, maintenanceBlocksConsumedUpdate } from "./maintenance-lease";
/**
 * Windows Render Agent — Self-updater with dist/ hot-swap + restart.
 *
 * Lifecycle:
 *   1. On startup + every 10min, call agent-api get-latest-build
 *   2. If newer version, download dist.zip to temp
 *   3. Hot-swap: rename dist/ → dist.old/, extract dist.zip → dist/
 *   4. Restart: re-run the scheduled task (or spawn new process) and exit
 *   5. If new process fails health within 60s, rollback dist.old/ → dist/
 *
 * Constraints:
 *   - Never updates while rendering (waits for idle)
 *   - Does not require admin interaction
 *   - Only replaces dist/ (compiled JS) — node.exe + node_modules stay, so a release
 *     that needs a different runtime is refused until the installer runs (#2184)
 */

import { config } from "./config";
import { logger } from "./common/logger.js";
import * as api from "./api-client";
import {
  existsSync, renameSync, unlinkSync, mkdirSync,
  rmSync, createWriteStream, statSync,
} from "node:fs";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createHash } from "node:crypto";
import { execSync, spawn } from "node:child_process";
import path from "node:path";
import { assertTrustedDownloadUrl, assertTrustedFinalUrl, normalizeChecksum } from "./update-guard";
import { releaseNeedsInstaller } from "./runtime-id";

// ── Types ──────────────────────────────────────────────────────

export interface UpdateInfo {
  latest_version: string;
  download_url: string;
  checksum_sha256: string;
  release_notes?: string;
  published_at?: string;
  runtime_id?: string | null;
}

export interface UpdateState {
  updateAvailable: boolean;
  latestVersion: string | null;
  lastCheckAt: string | null;
  updating: boolean;
  lastError: string | null;
  /** The published release needs a runtime or packages only the installer can deliver. */
  installerNeeded: boolean;
}

// ── Module state ────────────────────────────────────────────

const CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
const HEALTH_CHECK_TIMEOUT_MS = 60_000;
export const RESTART_EXIT_CODE = 77;

const state: UpdateState = {
  updateAvailable: false,
  latestVersion: null,
  lastCheckAt: null,
  updating: false,
  lastError: null,
  installerNeeded: false,
};

/** Release already reported as needing the installer, so each is reported once. */
let installerReportedFor: string | null = null;

let activeJobsRef: () => number = () => 0;
let checkTimer: ReturnType<typeof setInterval> | null = null;

// ── Public API ───────────────────────────────────────────────

export function getUpdateState(): UpdateState {
  return { ...state };
}

export function initUpdater(opts: {
  getActiveJobs: () => number;
  agentId: string;
}) {
  activeJobsRef = opts.getActiveJobs;

  // Initial check after 30s (let agent settle first)
  setTimeout(() => checkForUpdate(opts.agentId), 30_000);

  // Periodic check every 10 minutes
  checkTimer = setInterval(() => checkForUpdate(opts.agentId), CHECK_INTERVAL_MS);

  logger.info("Self-updater initialized", { checkIntervalMinutes: 10 });
}

export async function triggerImmediateUpdate(agentId: string, bypassIdleCheck = false): Promise<void> {
  await checkForUpdate(agentId, true, bypassIdleCheck);
}

// ── Version comparison ──────────────────────────────────────────

function parseVersion(v: string): number[] {
  return v.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
}

function isNewer(remote: string, local: string): boolean {
  const r = parseVersion(remote);
  const l = parseVersion(local);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const rv = r[i] ?? 0;
    const lv = l[i] ?? 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

// ── Install directory detection ───────────────────────────────────

/**
 * The agent is installed at: $INSTDIR/dist/index.js run by $INSTDIR/node.exe
 * So the install root is two levels up from __dirname (dist/).
 */
function getInstallDir(): string {
  // __dirname = .../WindowsAgent/dist
  return path.dirname(__dirname);
}

// ── Detect launcher supervision ──────────────────────────────

const TASK_NAME = "PopDAM Windows Render Agent";

/**
 * Detect if we're running under popdam-launcher.bat (which loops on exit code 77).
 * Heuristic: check if POPDAM_LAUNCHER env var is set (launcher sets this), or
 * if the parent process name contains "cmd.exe" launched from our install dir.
 */
function isUnderLauncher(): boolean {
  return process.env.POPDAM_LAUNCHER === "1";
}

/**
 * Restart the agent process in a backward-compatible way:
 *  1. If running under popdam-launcher.bat → just exit(77), launcher will restart us.
 *  2. Otherwise → try schtasks /run to restart the Scheduled Task, then exit.
 *  3. If schtasks fails → spawn a detached node process as last resort, then exit.
 */
function restartAgent(reason: string): never {
  if (isUnderLauncher()) {
    logger.info(`Restarting via launcher exit code (${reason})`, {
      mode: "launcher",
      exitCode: RESTART_EXIT_CODE,
    });
    process.exit(RESTART_EXIT_CODE);
  }

  // Fallback 1: Try schtasks /run
  logger.info(`Launcher not detected — attempting schtasks restart (${reason})`, {
    mode: "schtasks-fallback",
    taskName: TASK_NAME,
  });
  try {
    execSync(`schtasks /run /tn "${TASK_NAME}"`, { timeout: 10_000, stdio: "ignore" });
    logger.info("schtasks /run succeeded — exiting current process");
    process.exit(0);
  } catch (e) {
    logger.warn("schtasks /run failed — trying direct spawn fallback", {
      error: (e as Error).message,
    });
  }

  // Fallback 2: Spawn a new detached node process
  const installDir = getInstallDir();
  const nodeExe = path.join(installDir, "node.exe");
  const entryPoint = path.join(installDir, "dist", "index.js");

  try {
    const child = spawn(nodeExe, [entryPoint], {
      cwd: installDir,
      detached: true,
      stdio: "ignore",
      env: { ...process.env },
    });
    child.unref();
    logger.info("Spawned detached replacement process", {
      mode: "spawn-fallback",
      pid: child.pid,
    });
    process.exit(0);
  } catch (e) {
    logger.error("All restart methods failed — agent will stop until next logon/reboot", {
      error: (e as Error).message,
    });
    process.exit(RESTART_EXIT_CODE); // Last resort: exit 77 in hopes something restarts us
  }
}

// ── Check + download + swap ─────────────────────────────────────

let updateOperation: Promise<void> | undefined;
async function checkForUpdate(agentId: string, forceApply = false, bypassIdleCheck = false): Promise<void> {
  // Consumed commands wait their turn with original flags. Periodic checks may
  // reuse an in-flight check; only one operation may ever swap installation files.
  if (!forceApply && updateOperation) return updateOperation;
  while (updateOperation) await updateOperation;
  const operation = performUpdateCheck(agentId, forceApply, bypassIdleCheck);
  updateOperation = operation;
  try { await operation; }
  finally { if (updateOperation === operation) updateOperation = undefined; }
}
async function performUpdateCheck(agentId: string, forceApply: boolean, bypassIdleCheck: boolean): Promise<void> {
  try {
    logger.info("Checking for updates...");
    const info = await api.getLatestBuild();

    // Clear any previous error — we successfully contacted the server
    state.lastError = null;
    state.lastCheckAt = new Date().toISOString();
    state.latestVersion = info.latest_version;

    const currentVersion = config.version;
    const newer = isNewer(info.latest_version, currentVersion);

    state.updateAvailable = newer;
    state.installerNeeded = releaseNeedsInstaller(info.runtime_id, config.runtimeId);

    if (!newer && !forceApply) {
      logger.info("Already on latest version", {
        current: currentVersion,
        latest: info.latest_version,
      });
      return;
    }

    if (newer) {
      logger.info("Update available", {
        current: currentVersion,
        latest: info.latest_version,
      });
    }

    if (state.installerNeeded) {
      await refuseUntilInstalled(info, agentId);
      return;
    }

    if (forceApply) {
      // Never consume an immediate command during an administrative lease. Hold
      // its delivery accounting until expiry/release, then retain idle/force rules.
      while (maintenanceBlocksConsumedUpdate() ||
          (!bypassIdleCheck && activeJobsRef() > 0)) {
        await new Promise<void>(resolve => setTimeout(resolve, 1000));
      }
    } else if (maintenancePausesClaims(activeJobsRef(), 0, false, false)) return;

    // Wait for idle (no active render jobs) — unless bypass requested
    if (!bypassIdleCheck && activeJobsRef() > 0) {
      logger.info("Deferring update — render jobs active", {
        activeJobs: activeJobsRef(),
      });
      setTimeout(() => checkForUpdate(agentId, forceApply), 30_000);
      return;
    }
    if (bypassIdleCheck && activeJobsRef() > 0) {
      logger.warn("Forcing update despite active render jobs (force_apply_update command)", {
        activeJobs: activeJobsRef(),
      });
    }

    await applyUpdate(info, agentId);
  } catch (e) {
    const msg = (e as Error).message;
    state.lastError = msg;
    logger.error("Update check failed", { error: msg });
  }
}

/** Keep running the current code: the new code may need packages that are not here. */
async function refuseUntilInstalled(info: UpdateInfo, agentId: string): Promise<void> {
  if (installerReportedFor === info.latest_version) return;
  const message = "This update needs the installer";
  logger.warn(message, {
    current: config.version,
    latest: info.latest_version,
    installedRuntime: config.runtimeId,
    requiredRuntime: info.runtime_id,
  });
  installerReportedFor = info.latest_version;
  try {
    await api.reportUpdateStatus({
      agent_id: agentId,
      status: "installer_required",
      old_version: config.version,
      new_version: info.latest_version,
      error: message,
    });
  } catch (e) {
    installerReportedFor = null; // not delivered: report again at the next check
    logger.warn("Could not report that the installer is needed", { error: (e as Error).message });
  }
}

async function applyUpdate(info: UpdateInfo, agentId: string): Promise<void> {
  state.updating = true;
  state.lastError = null;

  const installDir = getInstallDir();
  const distDir = path.join(installDir, "dist");
  const distOldDir = path.join(installDir, "dist.old");
  const distNewDir = path.join(installDir, "dist.new");
  const zipPath = path.join(installDir, "dist-update.zip");

  try {
    // 0. Fail closed: pinned HTTPS release URL + mandatory checksum (#230)
    assertTrustedDownloadUrl(info.download_url);
    const expectedChecksum = normalizeChecksum(info.checksum_sha256);

    // 1. Download dist.zip
    logger.info("Downloading update...", { url: info.download_url });
    const res = await fetch(info.download_url);
    if (!res.ok || !res.body) {
      throw new Error(`Download failed: ${res.status} ${res.statusText}`);
    }
    if (res.url) assertTrustedFinalUrl(res.url);

    const ws = createWriteStream(zipPath);
    const nodeStream = Readable.fromWeb(res.body as import("stream/web").ReadableStream);
    await pipeline(nodeStream, ws);

    const zipSize = statSync(zipPath).size;
    logger.info("Download complete", { size: `${(zipSize / 1024).toFixed(0)} KB` });

    // 2. Verify checksum (mandatory)
    logger.info("Verifying checksum...");
    const fileBuffer = await readFile(zipPath);
    const hash = createHash("sha256").update(fileBuffer).digest("hex");
    if (hash !== expectedChecksum) {
      throw new Error(
        `Checksum mismatch: expected ${expectedChecksum}, got ${hash}`
      );
    }
    logger.info("Checksum verified");

    // 3. Extract to dist.new/
    logger.info("Extracting update...");
    if (existsSync(distNewDir)) rmSync(distNewDir, { recursive: true });
    mkdirSync(distNewDir, { recursive: true });

    // Use PowerShell to extract (available on all Windows)
    // SilentlyContinue suppresses the blue progress bar that flashes in the console
    execSync(
      `powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; Expand-Archive -Path '${zipPath}' -DestinationPath '${distNewDir}' -Force"`,
      { timeout: 30_000 }
    );

    // Verify extraction produced files
    const extractedIndex = path.join(distNewDir, "index.js");
    if (!existsSync(extractedIndex)) {
      // Maybe extracted into a single subdirectory — flatten it
      const { readdirSync } = await import("node:fs");
      const entries = readdirSync(distNewDir);
      if (entries.length === 1) {
        const nestedDir = path.join(distNewDir, entries[0]);
        if (statSync(nestedDir).isDirectory() && existsSync(path.join(nestedDir, "index.js"))) {
          const flatDir = `${distNewDir}.flat`;
          if (existsSync(flatDir)) rmSync(flatDir, { recursive: true });
          renameSync(nestedDir, flatDir);
          rmSync(distNewDir, { recursive: true });
          renameSync(flatDir, distNewDir);
        }
      }
    }

    if (!existsSync(path.join(distNewDir, "index.js"))) {
      throw new Error("Extracted dist.zip does not contain index.js — aborting");
    }

    // 4. Atomic swap: dist → dist.old, dist.new → dist
    logger.info("Performing dist/ swap...");

    if (existsSync(distOldDir)) {
      rmSync(distOldDir, { recursive: true });
    }

    renameSync(distDir, distOldDir);
    renameSync(distNewDir, distDir);

    logger.info("Swap complete");

    // 5. Update package.json version — prefer the stamped copy from dist.zip,
    //    fall back to patching the existing one
    try {
      const pkgPath = path.join(installDir, "package.json");
      const distPkgPath = path.join(distDir, "package.json");
      if (existsSync(distPkgPath)) {
        // dist.zip includes a pre-stamped package.json — copy it to install root
        const { copyFileSync } = await import("node:fs");
        copyFileSync(distPkgPath, pkgPath);
        logger.info("Copied stamped package.json from dist.zip", {
          version: info.latest_version,
        });
      } else {
        // Legacy dist.zip without package.json — patch in place
        const pkg = JSON.parse(await readFile(pkgPath, "utf-8"));
        pkg.version = info.latest_version.replace(/^v/, "");
        await writeFile(pkgPath, JSON.stringify(pkg, null, 2), "utf-8");
        logger.info("Patched package.json version", { version: info.latest_version });
      }
    } catch (e) {
      logger.warn("Could not update package.json version", { error: (e as Error).message });
    }

    // 6. Save rollback info
    const rollbackInfo = {
      old_dist_path: distOldDir,
      new_version: info.latest_version,
      old_version: config.version,
      swapped_at: new Date().toISOString(),
      agent_id: agentId,
    };
    await mkdir(config.agentConfigDir, { recursive: true });
    await writeFile(
      path.join(config.agentConfigDir, "rollback-info.json"),
      JSON.stringify(rollbackInfo, null, 2),
      "utf-8"
    );

    // 7. Report to cloud
    try {
      await api.reportUpdateStatus({
        agent_id: agentId,
        status: "restarting",
        old_version: config.version,
        new_version: info.latest_version,
      });
    } catch { /* best effort */ }

    // 8. Clean up zip
    try { unlinkSync(zipPath); } catch { /* ok */ }

    // 9. Restart agent (launcher-aware with schtasks/spawn fallback)
    restartAgent("update applied");
  } catch (e) {
    const msg = (e as Error).message;
    state.lastError = msg;
    state.updating = false;
    logger.error("Update failed", { error: msg });

    // Cleanup
    try { if (existsSync(zipPath)) unlinkSync(zipPath); } catch { /* ok */ }
    try { if (existsSync(distNewDir)) rmSync(distNewDir, { recursive: true }); } catch { /* ok */ }

    // Report failure
    try {
      await api.reportUpdateStatus({
        agent_id: agentId,
        status: "failed",
        old_version: config.version,
        new_version: info.latest_version,
        error: msg,
      });
    } catch { /* best effort */ }
  }
}

// ── Post-restart health check + rollback ──────────────────────────

export async function postRestartHealthCheck(agentId: string): Promise<void> {
  const rollbackInfoPath = path.join(config.agentConfigDir, "rollback-info.json");

  let previousVersion = process.env.POPDAM_PREVIOUS_VERSION || "";
  let rollbackDist = process.env.POPDAM_ROLLBACK_DIST || "";

  // Scheduled-task restarts do not preserve env vars; recover rollback context from disk.
  if (!previousVersion || !rollbackDist) {
    try {
      if (existsSync(rollbackInfoPath)) {
        const raw = await readFile(rollbackInfoPath, "utf-8");
        const info = JSON.parse(raw) as {
          old_version?: string;
          old_dist_path?: string;
          new_version?: string;
        };

        if (
          typeof info.old_version === "string" &&
          typeof info.old_dist_path === "string" &&
          info.new_version?.replace(/^v/, "") === config.version.replace(/^v/, "")
        ) {
          previousVersion = info.old_version;
          rollbackDist = info.old_dist_path;
        }
      }
    } catch (e) {
      logger.warn("Failed to read rollback-info.json", { error: (e as Error).message });
    }
  }

  if (!previousVersion || !rollbackDist) {
    return; // Not a post-update restart
  }

  logger.info("Post-update restart detected", {
    previousVersion,
    currentVersion: config.version,
    rollbackDist,
  });

  const startTime = Date.now();
  let healthy = false;

  while (Date.now() - startTime < HEALTH_CHECK_TIMEOUT_MS) {
    try {
      await api.heartbeat(agentId);
      healthy = true;
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }

  if (healthy) {
    logger.info("Post-update health check passed — update successful", {
      newVersion: config.version,
    });

    // Clean up old dist + rollback marker
    try {
      if (existsSync(rollbackDist)) rmSync(rollbackDist, { recursive: true });
    } catch { /* ok */ }
    try {
      if (existsSync(rollbackInfoPath)) unlinkSync(rollbackInfoPath);
    } catch { /* ok */ }

    try {
      await api.reportUpdateStatus({
        agent_id: agentId,
        status: "completed",
        old_version: previousVersion,
        new_version: config.version,
      });
    } catch { /* best effort */ }
  } else {
    logger.error("Post-update health check FAILED — rolling back!", {
      rollbackDist,
    });

    try {
      const installDir = getInstallDir();
      const distDir = path.join(installDir, "dist");
      const failedDir = path.join(installDir, "dist.failed");

      if (existsSync(rollbackDist)) {
        if (existsSync(failedDir)) rmSync(failedDir, { recursive: true });
        renameSync(distDir, failedDir);
        renameSync(rollbackDist, distDir);

        try {
          if (existsSync(rollbackInfoPath)) unlinkSync(rollbackInfoPath);
        } catch { /* ok */ }

        try {
          await api.reportUpdateStatus({
            agent_id: agentId,
            status: "rolled_back",
            old_version: previousVersion,
            new_version: config.version,
            error: "Health check failed within 60s — rolled back",
          });
        } catch { /* best effort */ }

        // Restart with old code (launcher-aware with fallback)
        restartAgent("rollback applied");
      } else {
        logger.error("Rollback dist not found — cannot rollback", { rollbackDist });
      }
    } catch (e) {
      logger.error("Rollback failed", { error: (e as Error).message });
    }
  }
}
