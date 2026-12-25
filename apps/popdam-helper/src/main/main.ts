/**
 * Electron main process entry point.
 *
 * Startup sequence:
 *  1. Single-instance lock (prevent multiple copies)
 *  2. Register popdam:// protocol (Windows needs this before app.ready)
 *  3. App ready → create tray, init queue, load active checkouts
 *  4. Start heartbeat timer
 */

import { app, BrowserWindow, dialog } from "electron";
import { electronApp, optimizer } from "@electron-toolkit/utils";
import { autoUpdater } from "electron-updater";
import { createAutoInstaller, UPDATE_FAILED_ARG, UPDATE_RETRY_MS } from "./autoInstall";
import { createTray, updateTrayIcon, showWindow, showNotification } from "./tray";
import { registerIpcHandlers } from "./ipc";
import { registerProtocol } from "./protocol";
import { initQueue, setProgressCallback, setVerifyingCallback, setFailedCallback, setQueueErrorCallback, processQueue } from "./uploadQueue";
import { loadActiveCheckouts, onCheckoutsChanged, updateUploadProgress, markVerifying, markUploadFailed, reconcileVerifyingCheckouts, getActiveCheckouts, findCheckoutByWorkspacePath, checkin } from "./checkoutManager";
import { heartbeat } from "./damClient";
import { getSeafileHealthAsync } from "./seafileAdapter";
import { loadConfig, getConfig } from "./config";
import { log } from "./logger";
import { startLocalServer, setEditorEventCallback } from "./localServer";
import { HEARTBEAT_INTERVAL_MS, HELPER_VERSION } from "@shared/constants";
import { sendToRenderer } from "./tray";

// ── Single instance lock ──────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

// ── Protocol registration (must happen before app.ready on Windows) ───────────
if (process.defaultApp) {
  // Dev mode — register with electron executable
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient("popdam", process.execPath, [process.argv[1]]);
  }
} else {
  app.setAsDefaultProtocolClient("popdam");
}

registerProtocol();

// ── macOS: hide dock icon (we're a menu-bar app) ──────────────────────────────
if (process.platform === "darwin") {
  app.dock?.hide();
}

// ── Stale-checkout reminders (#3) ─────────────────────────────────────────────
const REMINDER_AGE_MS = 60 * 60 * 1000;         // remind once a file is 60 min old
const REMINDER_CHECK_INTERVAL_MS = 10 * 60 * 1000; // re-check every 10 min
const lastRemindedAt = new Map<string, number>();

function remindStaleCheckouts(): void {
  const now = Date.now();
  for (const co of getActiveCheckouts()) {
    // Only plain "active" checkouts — uploading/verifying/error have their own
    // loud surfacing. And only ones with actual local edits: a checked-out-but-
    // untouched file has nothing to lose, so nagging about it would be noise.
    if (co.status !== "active" || !co.editedSinceCheckout) continue;
    const editedAt = co.lastEditedAt
      ? new Date(co.lastEditedAt).getTime()
      : new Date(co.checkedOutAt).getTime();
    if (now - editedAt < REMINDER_AGE_MS) continue;
    if (now - (lastRemindedAt.get(co.id) ?? 0) < REMINDER_AGE_MS) continue;
    lastRemindedAt.set(co.id, now);
    const mins = Math.round((now - editedAt) / 60000);
    const since = mins >= 120 ? `${Math.floor(mins / 60)}h` : `${mins}m`;
    showNotification(
      "You have edits not saved to the server",
      `"${co.filename}" was edited ${since} ago and hasn't been checked in. Open POP DAM Helper and click Check In so your work reaches the server.`,
    );
  }
}

// ── Proactive SeaDrive library warning (#4) ───────────────────────────────────
async function warnIfSeaDriveLibrariesMissing(): Promise<void> {
  const cfg = getConfig();
  if (cfg.preferredProvider && cfg.preferredProvider !== "seafile") return;
  const libs = cfg.seafileLibraries ?? [];
  if (libs.length === 0) return;

  const health = await getSeafileHealthAsync(cfg);
  if (!health.root) {
    showNotification(
      "SeaDrive not detected",
      "POP DAM Helper can't find SeaDrive. Install it and sign in — otherwise checking out work-from-home files won't work.",
    );
    return;
  }
  // Only warn when NONE are found: a user may legitimately have access to just
  // some libraries, so a per-library nag would be a false alarm. The Settings
  // panel shows the per-library mounted/missing breakdown.
  const missing = libs.filter((library) => health.librariesMissing.includes(library.seaDriveFolder));
  if (missing.length === libs.length) {
    showNotification(
      "PopDAM libraries not found in SeaDrive",
      `None of your PopDAM libraries are visible in SeaDrive yet (${missing.map((m) => m.displayName).join(", ")}). Open SeaDrive and make sure they're synced/enabled.`,
    );
  }
}

// ── App ready ─────────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  electronApp.setAppUserModelId("com.popcreations.popdam-helper");

  app.on("browser-window-created", (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  const config = loadConfig();
  registerIpcHandlers();
  createTray();
  startLocalServer();

  // Photoshop plugin → Helper: when the user closes a checked-out file that has
  // un-checked-in edits, offer to check it in right then.
  setEditorEventCallback((event, filePath) => {
    if (event !== "documentClosed") return;
    const rec = findCheckoutByWorkspacePath(filePath);
    if (!rec || rec.status !== "active" || !rec.editedSinceCheckout) return;
    showWindow();
    dialog
      .showMessageBox({
        type: "question",
        buttons: ["Check In Now", "Later"],
        defaultId: 0,
        cancelId: 1,
        title: "You closed an edited file",
        message: `You just closed "${rec.filename}".`,
        detail: "It has edits that aren't on the server yet. Check it in now?",
      })
      .then((r) => {
        if (r.response === 0) {
          checkin(rec.id).catch((e: unknown) =>
            showNotification("Check in failed", e instanceof Error ? e.message : String(e)),
          );
        }
      });
  });

  // First run: open the popup automatically so the user knows the app is running
  // and can complete setup (root mappings, workspace folder).
  if (!config.deviceId || config.rootMappings.length === 0) {
    setTimeout(() => showWindow(), 600);
  }

  // Init SQLite upload queue
  initQueue();
  setProgressCallback((checkoutId, percent) => {
    updateUploadProgress(checkoutId, percent);
    sendToRenderer("checkouts-changed");
    updateTrayIcon();
  });
  // Seafile check-ins stay in 'verifying' after upload until the bridge agent
  // confirms receipt on the Synology — keep them visible, don't mark complete.
  setVerifyingCallback((checkoutId) => {
    markVerifying(checkoutId);
    sendToRenderer("checkouts-changed");
    updateTrayIcon();
  });
  // Permanent upload failure → this means the user's work did NOT reach the
  // server. Make it impossible to miss: persist it on the checkout, fire a
  // desktop notification, open the popup so the error card is visible, AND pop a
  // modal dialog. A single toast can be missed; "your file isn't saved" must not.
  setFailedCallback((checkoutId, message) => {
    markUploadFailed(checkoutId, message);
    sendToRenderer("checkouts-changed");
    updateTrayIcon();
    showWindow();
    // Missing Synology credentials → take the user straight to the field.
    if (/credential/i.test(message)) {
      showNotification("Check-in needs your Synology credentials", message);
      sendToRenderer("open-settings", "credentials");
      return;
    }
    showNotification("Check-in failed — file NOT saved to the server", message);
    dialog.showMessageBox({
      type: "error",
      title: "Check-in failed — file NOT saved to the server",
      message: "Your edited file could not be uploaded to the server.",
      detail: `${message}\n\nYour edits are still safe in your workspace. Open POP DAM Helper and click "Check In" again to retry.`,
      buttons: ["OK"],
    });
  });

  setQueueErrorCallback((message) => {
    sendToRenderer("checkouts-changed");
    updateTrayIcon();
    showNotification("PopDAM can't read its upload list", message);
  });

  // Resume any queued uploads from before restart
  void processQueue().catch((e: unknown) => log.error("Upload queue failed:", e));

  // Load active checkouts from server
  await loadActiveCheckouts();
  updateTrayIcon();

  // Proactive startup check: if the user is on the Seafile/WFH path but SeaDrive
  // (or all of their PopDAM libraries) can't be found, tell them now — don't
  // wait for a checkout to fail.
  void warnIfSeaDriveLibrariesMissing().catch((error) => {
    log.warn("SeaDrive startup health check failed:", error);
  });

  // Periodic reminder: a file checked out and edited but never checked in is the
  // classic "worked for hours, never saved to the server" trap. Nudge hourly.
  setInterval(remindStaleCheckouts, REMINDER_CHECK_INTERVAL_MS);

  // Notify renderer whenever checkout state changes
  onCheckoutsChanged(() => {
    sendToRenderer("checkouts-changed");
    updateTrayIcon();
    // Every unblock path (upload, discard, Seafile verify) funnels through here.
    autoInstaller?.onCheckoutsChanged();
  });

  // Heartbeat — reads deviceId dynamically so it works after OAuth sign-in
  setInterval(async () => {
    const cfg = getConfig();
    if (cfg.deviceId) {
      await heartbeat({ device_id: cfg.deviceId });
    }
    // Pick up bridge-agent verification results: 'verifying' → complete (lock
    // released) or flagged if the file never arrived intact before the deadline.
    await reconcileVerifyingCheckouts();
  }, HEARTBEAT_INTERVAL_MS);

  // Auto-update check — silently checks GitHub for a newer release
  autoUpdater.logger = log;
  // Pin the feed to the Helper's own release tag (#1392). The GitHub provider
  // follows the repo-wide "latest" release, which the Windows-agent publisher
  // also claims; that release has no latest.yml, so updates 404'd.
  autoUpdater.setFeedURL({
    provider: "generic",
    url: "https://github.com/u2giants/popdam3/releases/download/popdam-helper-latest/",
  });
  const lastUpdateFailed = process.argv.includes(UPDATE_FAILED_ARG);
  if (lastUpdateFailed) {
    log.error(`The last update did not install; still on v${HELPER_VERSION}`);
    showNotification(
      "Update not installed",
      "POP DAM Helper could not install its update. It still works as before and will try again in 30 minutes.",
    );
  }
  // Install downloaded updates without waiting for a tray Quit (#1423).
  const installer = createAutoInstaller({
    getCheckouts: getActiveCheckouts,
    install: () => autoUpdater.quitAndInstall(true, true),
    log: (m) => log.info(m),
    retryDelayMs: lastUpdateFailed ? UPDATE_RETRY_MS : undefined,
  });
  autoInstaller = installer;
  autoUpdater.on("update-downloaded", (info) => {
    installer.onUpdateDownloaded(info.version);
  });
  const checkForUpdates = () =>
    autoUpdater.checkForUpdatesAndNotify().catch((e: unknown) => {
      log.debug("Auto-update check skipped:", (e as Error).message);
    });
  checkForUpdates();
  setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL_MS);

  log.info(`POP DAM Helper v${HELPER_VERSION} started`);
});

// ── macOS: don't quit when all windows close ──────────────────────────────────
app.on("window-all-closed", () => {});

// ── Quit guard ────────────────────────────────────────────────────────────────
// Don't let the user quit (and walk away) while files are checked out and not
// yet confirmed on the server. Their edits live only in the local workspace
// until a check-in finishes uploading — quitting silently here is exactly how
// someone loses hours of work without knowing. Warn, and require confirmation.
let autoInstaller: ReturnType<typeof createAutoInstaller> | null = null;
const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
let quitConfirmed = false;
app.on("before-quit", (event) => {
  const outstanding = getActiveCheckouts().filter(
    (c) => !["complete", "discarded"].includes(c.status),
  );
  if (outstanding.length === 0 || quitConfirmed) {
    log.info("POP DAM Helper shutting down");
    return;
  }

  event.preventDefault();
  const unsaved = outstanding.filter(
    (c) =>
      ["uploading", "verifying", "checkin_queued", "error"].includes(c.status) ||
      (c.status === "active" && c.editedSinceCheckout),
  );
  const detail = unsaved.length
    ? `${unsaved.length} file(s) have edits that are NOT on the server yet. If you quit now they won't be uploaded until you reopen the Helper and check in.`
    : `${outstanding.length} file(s) are checked out (no local edits detected). They're not on the server until you check them in.`;

  const choice = dialog.showMessageBoxSync({
    type: "warning",
    buttons: ["Stay open", "Quit anyway"],
    defaultId: 0,
    cancelId: 0,
    title: "Files not yet saved to the server",
    message: "POP DAM Helper has checked-out files that aren't on the server yet.",
    detail,
  });
  if (choice === 1) {
    quitConfirmed = true;
    app.quit();
  } else {
    // A silent update restart was blocked by a new checkout; retry later.
    autoInstaller?.onInstallAborted();
  }
});
