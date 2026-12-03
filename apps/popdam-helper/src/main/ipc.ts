/**
 * IPC handlers — the bridge between the renderer (React UI) and the main process.
 * The renderer never calls Node APIs directly; it goes through these handlers.
 */

import { ipcMain, dialog, app } from "electron";
import { join } from "path";
import { getConfig, saveConfig } from "./config";
import { refreshSession } from "./session";
import { clearSession, storeSession, storeToken, loadToken, loadSession } from "./credentials";
import {
  getActiveCheckouts,
  checkin,
  discard,
  revealFile,
  openFile,
  resetUploadingCheckouts,
  retryFailedUploads,
} from "./checkoutManager";
import { getPendingJobs, getQueueError, repairQueue } from "./uploadQueue";
import { fetchConfig, discoverSupabaseConfig } from "./damClient";
import { validateRoot } from "./rootValidator";
import { getSeafileHealthAsync, testSeafileMapping } from "./seafileAdapter";
import { startMicrosoftOAuth } from "./oauth";
import { shell } from "electron";
import { log } from "./logger";
import { stagePhotoshopPlugin } from "./editorToken";
import type { LocalConfig } from "@shared/types";

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const payloadB64 = token.split(".")[1];
    if (!payloadB64) return null;
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function getAuthState(): Promise<{
  ok: true;
  data: { loggedIn: boolean; userId: string | null; email: string | null; accessToken: string | null };
}> {
  const session = loadSession();
  if (!session) {
    return { ok: true, data: { loggedIn: false, userId: null, email: null, accessToken: null } };
  }
  // Decode JWT payload to extract sub (userId) and email without a crypto library.
  let accessToken: string | null = session.accessToken;
  const initialPayload = decodeJwtPayload(session.accessToken);
  let userId = typeof initialPayload?.sub === "string" ? initialPayload.sub : null;
  let email = typeof initialPayload?.email === "string" ? initialPayload.email : null;
  const exp = typeof initialPayload?.exp === "number" ? initialPayload.exp : null;
  if (exp !== null && exp * 1000 <= Date.now()) {
    // Expired access token: refresh instead of signing out (#1396), then re-decode
    // the fresh token so userId and email reflect the refreshed JWT (#1412).
    accessToken = await refreshSession();
    if (!accessToken) {
      return { ok: true, data: { loggedIn: false, userId: null, email: null, accessToken: null } };
    }
    const freshPayload = decodeJwtPayload(accessToken);
    userId = typeof freshPayload?.sub === "string" ? freshPayload.sub : null;
    email = typeof freshPayload?.email === "string" ? freshPayload.email : null;
  }
  return { ok: true, data: { loggedIn: true, userId, email, accessToken } };
}

async function registerDeviceAfterSignIn(): Promise<void> {
  const config = getConfig();
  const { registerDevice } = await import("./damClient");
  const { loadActiveCheckouts } = await import("./checkoutManager");
  const { sendToRenderer } = await import("./tray");
  try {
    const reg = await registerDevice({
      device_name: config.deviceName,
      device_os: config.deviceOs,
      helper_version: (await import("@shared/constants")).HELPER_VERSION,
      device_id: config.deviceId,
    });
    if (reg.ok && reg.device_id !== config.deviceId) saveConfig({ deviceId: reg.device_id });
  } catch (e) {
    log.warn("Device registration failed after sign-in:", e);
  }
  await loadActiveCheckouts().catch(() => {});
  sendToRenderer("auth-changed");
  sendToRenderer("checkouts-changed");
}

export function registerIpcHandlers(): void {
  // ── Config ──────────────────────────────────────────────────────────────────
  ipcMain.handle("get-config", () => {
    return { ok: true, data: getConfig() };
  });

  ipcMain.handle("save-config", (_event, updates: Partial<LocalConfig>) => {
    try {
      const saved = saveConfig(updates);
      // Fixed settings (credentials, drive mapping) may unblock failed uploads.
      try {
        retryFailedUploads();
      } catch (err) {
        log.warn("Could not re-queue failed uploads after settings save:", (err as Error).message);
      }
      return { ok: true, data: saved };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  // ── Checkout state ──────────────────────────────────────────────────────────
  ipcMain.handle("get-checkouts", () => {
    return {
      ok: true,
      data: {
        checkouts: getActiveCheckouts(),
        uploadJobs: getPendingJobs(),
        queueError: getQueueError(),
      },
    };
  });

  ipcMain.handle("repair-upload-queue", () => {
    try {
      const aside = repairQueue();
      resetUploadingCheckouts();
      return { ok: true, data: { aside } };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  // ── File actions ────────────────────────────────────────────────────────────
  ipcMain.handle("open-file", (_event, checkoutId: string) => {
    openFile(checkoutId);
    return { ok: true };
  });

  ipcMain.handle("reveal-file", (_event, checkoutId: string) => {
    revealFile(checkoutId);
    return { ok: true };
  });

  ipcMain.handle("checkin", async (_event, checkoutId: string) => {
    try {
      await checkin(checkoutId);
      return { ok: true };
    } catch (e: unknown) {
      log.error("Check-in failed:", e);
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("discard", async (_event, checkoutId: string) => {
    try {
      await discard(checkoutId);
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  // ── DAM link ────────────────────────────────────────────────────────────────
  ipcMain.handle("open-dam", () => {
    const { damUrl } = getConfig();
    shell.openExternal(damUrl);
    return { ok: true };
  });

  // ── Auth ────────────────────────────────────────────────────────────────────
  ipcMain.handle("get-auth-state", getAuthState);

  ipcMain.handle("sign-in", async (_event, { email, password }: { email: string; password: string }) => {
    const { supabaseUrl, supabaseAnonKey, damUrl } = getConfig();
    const base = (supabaseUrl || damUrl).replace(/\/$/, "");
    if (!base) return { ok: false, error: "Set your DAM URL in Settings first" };
    const anonKey = supabaseAnonKey || "";
    try {
      const res = await fetch(`${base}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": anonKey,
        },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json() as Record<string, unknown>;
      if (!res.ok) {
        const msg = (json.error_description ?? json.message ?? "Sign-in failed") as string;
        return { ok: false, error: msg };
      }
      const accessToken = json.access_token as string;
      const refreshToken = json.refresh_token as string;
      storeSession(accessToken, refreshToken);

      await registerDeviceAfterSignIn();
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("sign-in-microsoft", async () => {
    try {
      await startMicrosoftOAuth();
      await registerDeviceAfterSignIn();
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("logout", () => {
    clearSession();
    return { ok: true };
  });

  // ── Folder picker ──────────────────────────────────────────────────────────
  ipcMain.handle("browse-for-folder", async () => {
    const result = await dialog.showOpenDialog({
      properties: ["openDirectory"],
      title: "Select the local folder for this NAS root",
    });
    return { ok: true, data: result.canceled ? null : (result.filePaths[0] ?? null) };
  });

  // ── Synology credentials ────────────────────────────────────────────────────
  ipcMain.handle("save-synology-credentials", async (
    _event,
    { username, password }: { username: string; password: string },
  ) => {
    try {
      await storeToken("synology_username", username);
      await storeToken("synology_password", password);
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  });

  ipcMain.handle("has-synology-credentials", async () => {
    const u = await loadToken("synology_username");
    return { ok: true, data: !!u };
  });

  // ── Root path validation ────────────────────────────────────────────────────
  ipcMain.handle("validate-root", async (_event, { path, rootId }: { path: string; rootId: string }) => {
    try {
      const result = await validateRoot(path, rootId);
      return { ok: true, data: result };
    } catch (e: unknown) {
      return { ok: false, error: String(e) };
    }
  });

  // ── Supabase URL discovery ──────────────────────────────────────────────────
  ipcMain.handle("discover-supabase-url", async (_event, damUrl: string) => {
    try {
      const { supabaseUrl, supabaseAnonKey } = await discoverSupabaseConfig(damUrl);
      saveConfig({ supabaseUrl, supabaseAnonKey });
      return { ok: true, data: supabaseUrl };
    } catch (e: unknown) {
      return { ok: false, error: String(e) };
    }
  });

  // ── Server root mappings ────────────────────────────────────────────────────
  ipcMain.handle("fetch-server-roots", async () => {
    try {
      const res = await fetchConfig();
      // Persist server-driven Seafile catalog + fallback policy. NOT preferredProvider —
      // that is per-machine/region (Brazil→seafile, USA→synology), set locally at install.
      const updates: Partial<LocalConfig> = {};
      if (Array.isArray(res.seafile_libraries)) {
        updates.seafileLibraries = res.seafile_libraries;
      }
      if (typeof res.synology_fallback_allowed === "boolean") {
        updates.synologyFallbackAllowed = res.synology_fallback_allowed;
      }
      if (res.seafile_server_url) {
        updates.seafileServerUrl = res.seafile_server_url;
      }
      if (Object.keys(updates).length) saveConfig(updates);
      return { ok: true, data: res.root_mappings };
    } catch (e: unknown) {
      return { ok: false, error: String(e) };
    }
  });

  // ── Seafile / SeaDrive ───────────────────────────────────────────────────────
  ipcMain.handle("get-storage-health", async () => {
    try {
      return { ok: true, data: await getSeafileHealthAsync(getConfig()) };
    } catch (e: unknown) {
      return { ok: false, error: String(e) };
    }
  });

  ipcMain.handle(
    "test-seafile-mapping",
    async (_event, { sampleRelativePath }: { sampleRelativePath: string }) => {
      try {
        return { ok: true, data: await testSeafileMapping(sampleRelativePath, getConfig()) };
      } catch (e: unknown) {
        return { ok: false, error: String(e) };
      }
    },
  );

  ipcMain.handle("save-seafile-token", async (_event, token: string) => {
    try {
      await storeToken("seafile_api_token", token);
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, error: String(e) };
    }
  });

  // Open the bundled Photoshop plugin folder so the user can sideload it via the
  // Adobe UXP Developer Tool (point UDT at this folder's manifest.json).
  ipcMain.handle("reveal-photoshop-plugin", () => {
    const resourcesPath = app.isPackaged
      ? process.resourcesPath
      : join(__dirname, "../../resources");
    // Stage a copy with this install's editor token beside the manifest; the
    // plugin must send that token to /editor-event.
    const pluginDir = stagePhotoshopPlugin(join(resourcesPath, "photoshop-plugin"));
    shell.openPath(pluginDir);
    return { ok: true, data: pluginDir };
  });
}
