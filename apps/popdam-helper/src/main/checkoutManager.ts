/**
 * Checkout state machine — coordinates the full checkout/check-in lifecycle.
 * This is the orchestrator: it calls damClient, fileOps, uploadQueue, and
 * chokidar to drive a checkout from start to finish.
 */

import { shell } from "electron";
import chokidar, { FSWatcher } from "chokidar";
import { existsSync } from "fs";
import { stat } from "fs/promises";
import { join, dirname, basename, resolve } from "path";
import {
  resolveAssetPath,
  copyToWorkspace,
  writeCheckoutMeta,
  waitForFileStable,
  createSnapshot,
  checkoutDir,
} from "./fileOps";
import { sha256File } from "./hash";
import {
  startCheckout as apiStartCheckout,
  prepareCheckin as apiPrepareCheckin,
  discardCheckout as apiDiscard,
  getOpenCheckouts,
  redrive as apiRedrive,
} from "./damClient";
import { enqueue, getQueueHealth, requeueFailed, hasJob, removeJob } from "./uploadQueue";
import { makeUploadQueueItem } from "@shared/upload-job";
import { getConfig } from "./config";
import { validateRoot } from "./rootValidator";
import {
  detectSeaDriveRootAsync,
  getSeafileHealthAsync,
  resolveSeafileTarget,
  ensureHydrated,
  getSeafileObjId,
} from "./seafileAdapter";
import { log } from "./logger";
import { joinWithinRoot, safePathSegment } from "./pathSafety";
import type { CheckoutRecord, RootMapping, StorageProvider } from "@shared/types";

// In-memory map of active checkouts: checkoutId → record
const active = new Map<string, CheckoutRecord>();
// File watchers keyed by checkoutId
const watchers = new Map<string, FSWatcher>();
// Checkouts currently being re-driven, to avoid double-enqueuing before the
// server clears redrive_requested.
const redriving = new Set<string>();

let changeListener: (() => void) | null = null;

export function onCheckoutsChanged(cb: () => void): void {
  changeListener = cb;
}

function notify(): void {
  changeListener?.();
}

/** Server-supplied id/filename -> workspace path, or "" when unsafe (#229). */
function safeWorkspaceFilePath(workspacePath: string, checkoutId: string, filename: string): string {
  try {
    return joinWithinRoot(checkoutDir(workspacePath, checkoutId), safePathSegment(filename));
  } catch (e) {
    log.warn(`Ignoring unsafe checkout path from server: ${(e as Error).message}`);
    return "";
  }
}

// ── Load from server on startup ───────────────────────────────────────────────

export async function loadActiveCheckouts(): Promise<void> {
  try {
    const res = await getOpenCheckouts();
    const config = getConfig();
    for (const co of res.checkouts ?? []) {
      const assetInfo = co.assets ?? { id: "", filename: "", relative_path: "" };
      const record: CheckoutRecord = {
        id: co.id,
        assetId: assetInfo.id ?? "",
        userId: "",
        deviceId: null,
        status: co.status as CheckoutRecord["status"],
        checkedOutAt: co.checked_out_at,
        checkedInAt: null,
        filename: assetInfo.filename ?? "",
        relativePath: assetInfo.relative_path ?? "",
        rootId: "",
        sourceHash: co.source_hash,
        sourceSize: co.source_size,
        workspacePath: safeWorkspaceFilePath(config.workspacePath, co.id, assetInfo.filename ?? ""),
        snapshotPath: null,
        uploadProgress: null,
        errorMessage: null,
      };
      // On restart we lost in-memory edit state — infer it from the workspace
      // file's mtime vs the checkout time so a file edited before a restart is
      // still flagged as having un-checked-in work.
      try {
        if (record.workspacePath) {
          const mt = (await stat(record.workspacePath)).mtime.getTime();
          if (mt > new Date(record.checkedOutAt).getTime() + 1000) {
            record.editedSinceCheckout = true;
            record.lastEditedAt = new Date(mt).toISOString();
          }
        }
      } catch {
        /* ignore */
      }

      active.set(co.id, record);
      watchFile(co.id, record.workspacePath);
    }
    notify();
  } catch (e) {
    log.warn("Failed to load active checkouts from server:", e);
  }
}

// ── Checkout ──────────────────────────────────────────────────────────────────

export async function checkout(
  token: string,
  assetId?: string,
): Promise<{ checkoutId: string; workspacePath: string }> {
  return completeCheckout(await claimCheckout(token, assetId));
}

export async function claimCheckout(token: string, assetId?: string) {
  const config = getConfig();

  const res = await apiStartCheckout({
    token,
    asset_id: assetId,
    device_id: config.deviceId,
    helper_version: config.helperVersion,
    computer_id: config.deviceName,
  });

  return { res, config };
}

export async function completeCheckout({ res, config }: Awaited<ReturnType<typeof claimCheckout>>) {
  const { checkout_id, asset, root_mappings } = res;

  // From here on the server has already created the checkout lock. If anything
  // below throws (source not synced locally, no folder mapping, hydration
  // timeout, copy error), we must release that lock — otherwise the asset is
  // left orphaned "checked out" with nothing in the Helper, and the web UI is
  // stuck on "Check In" forever. Release + rethrow so the caller can surface it.
  try {
    return await resolveCopyAndOpen(checkout_id, asset, root_mappings, config, res.open_after_checkout);
  } catch (e) {
    log.error(
      `Checkout ${checkout_id} failed after the server lock was created — releasing the lock:`,
      (e as Error).message,
    );
    await apiDiscard(checkout_id).catch((de) =>
      log.warn(`Could not release orphaned lock ${checkout_id}:`, (de as Error).message),
    );
    throw e;
  }
}

/**
 * The half of a checkout that runs AFTER the server lock exists: resolve the
 * source file (Seafile/SeaDrive or Synology), copy it into the private
 * workspace, record it, and open it. `completeCheckout` releases the server
 * lock if any of this throws.
 */
async function resolveCopyAndOpen(
  checkout_id: string,
  asset: Awaited<ReturnType<typeof apiStartCheckout>>["asset"],
  root_mappings: Awaited<ReturnType<typeof apiStartCheckout>>["root_mappings"],
  config: ReturnType<typeof getConfig>,
  openAfterCheckout: boolean,
): Promise<{ checkoutId: string; workspacePath: string }> {
  // Merge server root_mappings with locally saved paths
  const localMappings = config.rootMappings;
  const mergedMappings: RootMapping[] = root_mappings.map((rm) => {
    const local = localMappings.find((l) => l.root_id === rm.root_id);
    return {
      root_id: rm.root_id,
      display_name: rm.display_name || rm.root_id,
      local_path: local?.local_path ?? "",
      marker_verified: local?.marker_verified ?? false,
    };
  });

  // Double-check each mapping's local path is still pointing at the right folder level
  for (const mapping of mergedMappings) {
    if (!mapping.local_path) continue;
    const vResult = await validateRoot(mapping.local_path, mapping.root_id);
    if (!vResult.ok) {
      if (vResult.reason === "too_deep" || vResult.reason === "too_shallow") {
        // Auto-correct in memory for this checkout — user should fix in Settings
        log.warn(`Root path level mismatch for "${mapping.root_id}" — correcting to ${vResult.suggestedPath}`);
        mapping.local_path = vResult.suggestedPath;
      } else if (vResult.reason === "wrong_root_id") {
        throw new Error(
          `Folder mapping for "${mapping.root_id}" points to the wrong NAS root ("${vResult.actual}"). Please fix your folder mappings in Settings.`,
        );
      }
      // no_marker and forbidden are non-blocking here — resolveAssetPath will fail if path is truly wrong
    }
  }

  const rootId = asset.relative_path.split("/")[0] ?? asset.relative_path.split("\\")[0];
  const preferred: StorageProvider = config.preferredProvider ?? "seafile";

  // Why Seafile didn't serve this checkout (if preferred). Carried into the
  // Synology-fallback error so the user sees the *real* reason ("SeaDrive client
  // not detected", "Libraries not mounted: …", hydration timeout) instead of a
  // misleading "set up your folder mappings" when SeaDrive simply isn't ready.
  let seafileIssue: string | null = null;

  const resolveSynologyPath = (): string => {
    try {
      return resolveAssetPath(rootId, asset.relative_path, mergedMappings);
    } catch {
      const base = seafileIssue
        ? `Could not get this file from SeaDrive (${seafileIssue}), and no Synology folder mapping is configured as a fallback.`
        : "No local path configured for this asset.";
      throw new Error(
        `${base}\n\nFix one of these in the Helper's Settings:\n• Install/sign in to SeaDrive and sync this library, or\n• map this NAS root to a local folder.`,
      );
    }
  };

  let sourcePath: string | null = null;
  let sourceProvider: StorageProvider = "synology";
  let seafileObjId: string | undefined;

  if (preferred === "seafile") {
    const seaDriveRoot = await detectSeaDriveRootAsync(config);
    // Gate on the mount root existing — NOT on Seafile health.available, which is
    // all-or-nothing (it requires EVERY configured library to be mounted, so a
    // Character Licensed checkout would wrongly fail just because Generic Decor
    // isn't synced). resolveSeafileTarget + ensureHydrated below already verify
    // the SPECIFIC library and file this asset needs, and fall back if missing.
    if (seaDriveRoot) {
      try {
        const target = await resolveSeafileTarget(asset.relative_path, config);
        // Confirm the file is fully local (or trigger + wait for hydration)
        await ensureHydrated(target.localPath, {
          onProgress: (s) =>
            log.debug(`Hydrating ${target.localPath}: ${s.state} ${s.bytesDone ?? 0}B`),
        });
        sourcePath = target.localPath;
        sourceProvider = "seafile";
        seafileObjId =
          (await getSeafileObjId(target.mapping.libraryId, target.pathInLib, config)) ?? undefined;
      } catch (e) {
        seafileIssue = (e as Error).message;
        if (!config.synologyFallbackAllowed) throw e;
        log.warn(`Seafile resolution failed, falling back to Synology: ${seafileIssue}`);
      }
    } else {
      // No mount root: fetch full health only now, for a useful message.
      const health = await getSeafileHealthAsync(config);
      if (!config.synologyFallbackAllowed) {
        throw new Error(
          "Seafile/SeaDrive is unavailable and fallback is not enabled for this account." +
            (health.detail ? `\n\n${health.detail}` : ""),
        );
      }
      seafileIssue = health.detail ?? "SeaDrive mount root not found";
      log.warn(`Seafile unavailable (${seafileIssue}); falling back to Synology.`);
    }
  }

  if (!sourcePath) {
    sourcePath = resolveSynologyPath();
    sourceProvider = "synology";
  }

  if (!existsSync(sourcePath)) {
    throw new Error(
      `File not found locally: ${sourcePath}\n\nIt may not have synced yet. Check your Seafile or Synology Drive client.`,
    );
  }

  const copied = await copyToWorkspace(
    sourcePath,
    checkout_id,
    asset.filename,
    config.workspacePath,
  );

  const destDir = checkoutDir(config.workspacePath, checkout_id);
  await writeCheckoutMeta(destDir, {
    checkout_id,
    asset_id: asset.asset_id,
    root_id: asset.relative_path.split("/")[0],
    relative_path: asset.relative_path,
    filename: asset.filename,
    checked_out_at: new Date().toISOString(),
    source_hash: asset.expected_hash ?? copied.hash,
    source_size: asset.expected_size ?? copied.size,
    dam_url: `${config.damUrl}/assets/${asset.asset_id}`,
    source_provider: sourceProvider,
    source_local_path: sourcePath,
    seafile_obj_id: seafileObjId,
  });

  const record: CheckoutRecord = {
    id: checkout_id,
    assetId: asset.asset_id,
    userId: "",
    deviceId: config.deviceId,
    status: "active",
    checkedOutAt: new Date().toISOString(),
    checkedInAt: null,
    filename: asset.filename,
    relativePath: asset.relative_path,
    rootId: asset.relative_path.split("/")[0],
    sourceHash: asset.expected_hash ?? copied.hash,
    sourceSize: asset.expected_size ?? copied.size,
    workspacePath: copied.workspacePath,
    snapshotPath: null,
    sourceProvider,
    sourceLocalPath: sourcePath,
    seafileObjId,
    uploadProgress: null,
    errorMessage: null,
  };

  active.set(checkout_id, record);
  watchFile(checkout_id, copied.workspacePath);
  notify();

  if (openAfterCheckout) {
    await shell.openPath(copied.workspacePath);
  }

  return { checkoutId: checkout_id, workspacePath: copied.workspacePath };
}

// ── Check-in ──────────────────────────────────────────────────────────────────

// Check-ins still being prepared (waiting for the save, snapshot, server
// call). A second trigger during that time must not look like a lost upload.
const checkinsInFlight = new Set<string>();

export async function checkin(checkoutId: string): Promise<void> {
  if (checkinsInFlight.has(checkoutId)) return;
  const record = active.get(checkoutId);
  if (!record) throw new Error(`Checkout ${checkoutId} not found`);

  const config = getConfig();

  // Refuse before telling the server anything if the local upload list is
  // unreadable — otherwise the server moves to checkin_queued for nothing.
  const health = getQueueHealth();
  if (!health.ok) throw new Error(health.message);

  // Retry of a failed upload: the server checkout is already checkin_queued
  // and refuses a second prepare-checkin, so re-run the existing job instead.
  if (requeueFailed(checkoutId).length > 0 || (record.status === "checkin_queued" && hasJob(checkoutId))) {
    record.errorMessage = null;
    updateStatus(checkoutId, "uploading");
    notify();
    return;
  }

  // The server already holds this checkout as checkin_queued but the local
  // upload list lost the job (e.g. after "Repair upload list"). A second
  // prepare-checkin would be refused, so say what to do instead.
  if (record.status === "checkin_queued") {
    record.errorMessage =
      "The upload for this check-in was lost. Discard this checkout and check the file out again.";
    notify();
    throw new Error(record.errorMessage);
  }

  updateStatus(checkoutId, "checkin_queued");
  checkinsInFlight.add(checkoutId);

  // If anything before the upload is enqueued fails (file still saving,
  // snapshot error, API error), return to "active" so the user can retry and
  // the record is not stuck in "Queuing check-in…" forever.
  try {

    if (!existsSync(record.workspacePath)) {
      throw new Error(`Workspace file missing: ${record.workspacePath}`);
    }

    // Wait for file to stop saving
    await waitForFileStable(record.workspacePath);

    // Snapshot
    const snap = await createSnapshot(
      record.workspacePath,
      checkoutId,
      record.filename,
      config.workspacePath,
    );

    // Tell DAM we're about to upload
    const instructions = await apiPrepareCheckin({
      checkout_id: checkoutId,
      snapshot_hash: snap.hash,
      snapshot_size: snap.size,
    });

    record.snapshotPath = snap.snapshotPath;

    // Enqueue async upload
    enqueue(makeUploadQueueItem(record, snap.snapshotPath, instructions.upload_instructions, config.preferredProvider));

  } catch (e) {
    updateStatus(checkoutId, "active");
    notify();
    throw e;
  } finally {
    checkinsInFlight.delete(checkoutId);
  }

  updateStatus(checkoutId, "uploading");
  notify();
}

/**
 * After the upload list is repaired, checkouts stuck "uploading" with no job
 * go back to "active" so the user can check in again.
 */
export function resetUploadingCheckouts(): number {
  let n = 0;
  for (const [id, rec] of active) {
    if (rec.status === "uploading") {
      updateStatus(id, "active");
      n++;
    }
  }
  if (n > 0) notify();
  return n;
}

// ── Discard ───────────────────────────────────────────────────────────────────

/**
 * Settings changed (e.g. Synology credentials or drive mapping fixed): give
 * every failed upload a fresh set of attempts.
 */
export function retryFailedUploads(): number {
  const ids = requeueFailed();
  for (const id of ids) {
    const rec = active.get(id);
    if (rec) {
      rec.errorMessage = null;
      updateStatus(id, "uploading");
    }
  }
  if (ids.length > 0) notify();
  return ids.length;
}

export async function discard(checkoutId: string): Promise<void> {
  await apiDiscard(checkoutId);
  // A failed upload left in the list would be sent again later, over the real file.
  try {
    removeJob(checkoutId);
  } catch (e) {
    log.warn(`Could not remove the upload of discarded checkout ${checkoutId}: ${(e as Error).message}`);
  }
  stopWatcher(checkoutId);
  active.delete(checkoutId);
  notify();
}

// ── Reveal ────────────────────────────────────────────────────────────────────

export function revealFile(checkoutId: string): void {
  const record = active.get(checkoutId);
  if (!record || !existsSync(record.workspacePath)) return;
  shell.showItemInFolder(record.workspacePath);
}

export function openFile(checkoutId: string): void {
  const record = active.get(checkoutId);
  if (!record || !existsSync(record.workspacePath)) return;
  shell.openPath(record.workspacePath);
}

// ── Accessors ─────────────────────────────────────────────────────────────────

export function getActiveCheckouts(): CheckoutRecord[] {
  return Array.from(active.values());
}

export function updateUploadProgress(checkoutId: string, percent: number): void {
  const record = active.get(checkoutId);
  if (!record) return;
  record.uploadProgress = percent;
  if (percent >= 100) {
    record.status = "complete";
    active.delete(checkoutId);
    stopWatcher(checkoutId);
  }
  notify();
}

function updateStatus(checkoutId: string, status: CheckoutRecord["status"]): void {
  const record = active.get(checkoutId);
  if (!record) return;
  record.status = status;
  notify();
}

/**
 * The upload finished but the server is holding the lock in 'verifying' until
 * the bridge agent confirms the file landed intact on the Synology (Seafile
 * sources). Keep the checkout visible — it is NOT done yet.
 */
export function markVerifying(checkoutId: string): void {
  const record = active.get(checkoutId);
  if (!record) return;
  record.status = "verifying";
  record.uploadProgress = 100;
  record.errorMessage = null;
  notify();
}

/**
 * An upload exhausted all retries. Surface it on the checkout so the user sees
 * an actionable error instead of a checkout stuck in "uploading" forever. The
 * lock stays held (the file never landed), so the user can retry check-in.
 */
export function markUploadFailed(checkoutId: string, message: string): void {
  const record = active.get(checkoutId);
  if (!record) return;
  record.status = "error";
  record.errorMessage = message;
  notify();
}

/**
 * Reconcile locally-'verifying' checkouts against the server. The bridge agent
 * flips them to 'complete' once it confirms receipt (they drop out of the open
 * list), or the server flags verify_failed_at if the file never arrives intact
 * before the deadline (lock stays held — surfaced as an error to the user).
 * Only touches records currently in 'verifying' so it never disturbs in-flight
 * uploads or active edits.
 */
export async function reconcileVerifyingCheckouts(): Promise<void> {
  const verifying = getActiveCheckouts().filter((r) => r.status === "verifying");
  if (verifying.length === 0) return;

  let res;
  try {
    res = await getOpenCheckouts();
  } catch (e) {
    log.warn("Could not reconcile verifying checkouts:", (e as Error).message);
    return;
  }

  const serverById = new Map((res.checkouts ?? []).map((c) => [c.id, c]));
  let changed = false;

  for (const rec of verifying) {
    const server = serverById.get(rec.id) as
      | {
          status: string;
          verify_failed_at?: string | null;
          verify_error?: string | null;
          redrive_requested?: boolean;
        }
      | undefined;

    if (!server) {
      // No longer open → bridge agent confirmed receipt and it completed.
      rec.status = "complete";
      active.delete(rec.id);
      stopWatcher(rec.id);
      redriving.delete(rec.id);
      changed = true;
      continue;
    }

    if (server.status === "error") {
      // Auto-resolved past the deadline: lock released, asset freed. Surface the
      // server's explanation so the designer knows to check in again.
      rec.status = "error";
      rec.errorMessage =
        server.verify_error ??
        "Check-in could not be confirmed. Your work is saved locally — please check in again.";
      redriving.delete(rec.id);
      changed = true;
      continue;
    }

    if (server.redrive_requested) {
      // Server asked us to re-upload the retained snapshot to self-heal.
      void triggerRedrive(rec);
    }

    if (server.verify_failed_at) {
      // Still locked, but flagged — verification hasn't succeeded yet.
      rec.errorMessage =
        server.verify_error ??
        "Still confirming this check-in reached the server…";
      changed = true;
    } else if (rec.errorMessage) {
      // Recovered (e.g. a re-drive cleared the flag) — drop the stale message.
      rec.errorMessage = null;
      changed = true;
    }
  }

  if (changed) notify();
}

/**
 * Re-upload a stuck check-in's snapshot to the Synology. Best-effort: if the
 * snapshot is no longer available locally (e.g. after an app restart) we skip and
 * let the server auto-resolve at its deadline.
 */
async function triggerRedrive(rec: CheckoutRecord): Promise<void> {
  if (redriving.has(rec.id)) return;
  if (!rec.snapshotPath || !existsSync(rec.snapshotPath)) {
    log.warn(`Re-drive requested for ${rec.id} but snapshot is unavailable locally — leaving for server auto-resolve`);
    return;
  }
  redriving.add(rec.id);
  try {
    const { upload_instructions: ui } = await apiRedrive(rec.id);
    const config = getConfig();
    enqueue(makeUploadQueueItem(rec, rec.snapshotPath, ui, config.preferredProvider, true));
    log.info(`Re-driving check-in ${rec.id} (re-uploading snapshot)`);
  } catch (e) {
    log.warn(`Re-drive trigger failed for ${rec.id}:`, (e as Error).message);
  } finally {
    // Clear shortly after so a later genuine re-request can proceed; the server
    // clears redrive_requested immediately, so this mainly guards the in-flight gap.
    redriving.delete(rec.id);
  }
}

// ── File watcher ──────────────────────────────────────────────────────────────

function watchFile(checkoutId: string, filePath: string): void {
  if (!existsSync(filePath)) return;
  stopWatcher(checkoutId);

  // Watch the containing directory (depth 0), not the single file. Editors like
  // Illustrator/Photoshop often save via atomic rename-replace (write a temp
  // file → rename it over the original), which on the original path looks like
  // unlink+add. Watching the file directly would misread that as "file deleted";
  // watching the directory + `atomic` sees it as a normal edit.
  const dir = dirname(filePath);
  const target = resolve(filePath);
  const watcher = chokidar.watch(dir, {
    persistent: true,
    ignoreInitial: true,
    depth: 0,
    atomic: true,
    awaitWriteFinish: { stabilityThreshold: 2000, pollInterval: 300 },
  });

  const onWrite = (changedPath: string): void => {
    if (resolve(changedPath) !== target) return;
    markEdited(checkoutId, filePath);
  };
  watcher.on("add", onWrite);
  watcher.on("change", onWrite);

  watcher.on("unlink", (changedPath) => {
    if (resolve(changedPath) !== target) return;
    // Could be an atomic save mid-flight (briefly removed, about to be recreated).
    // Confirm it's really gone after a short delay before flagging an error.
    setTimeout(() => {
      const record = active.get(checkoutId);
      if (!record || record.status !== "active") return;
      if (!existsSync(filePath)) {
        record.errorMessage = "Workspace file was deleted.";
        updateStatus(checkoutId, "error");
      }
    }, 2500);
  });

  watchers.set(checkoutId, watcher);
}

/**
 * Mark a checkout as edited since checkout (the workspace file was saved). Drives
 * the "edited — not checked in" badge, the hourly reminder, and the quit guard,
 * so work that exists only locally can't be silently lost.
 */
function markEdited(checkoutId: string, filePath: string): void {
  const record = active.get(checkoutId);
  if (!record || record.status !== "active") return; // ignore writes during upload
  log.debug(`Workspace file edited: ${filePath}`);
  const wasEdited = record.editedSinceCheckout;
  record.editedSinceCheckout = true;
  record.lastEditedAt = new Date().toISOString();
  if (!wasEdited) notify(); // first edit flips the badge in the UI
}

/** Find an active checkout by its workspace file path (used by the editor hook). */
export function findCheckoutByWorkspacePath(filePath: string): CheckoutRecord | null {
  const target = resolve(filePath);
  for (const rec of active.values()) {
    if (resolve(rec.workspacePath) === target) return rec;
  }
  return null;
}

function stopWatcher(checkoutId: string): void {
  const w = watchers.get(checkoutId);
  if (w) {
    w.close();
    watchers.delete(checkoutId);
  }
}
