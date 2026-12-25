/**
 * Synology File Station API client.
 *
 * Authenticates as the actual user (not a service account) so that
 * Synology audit logs record the correct username for every upload.
 *
 * API reference: Synology File Station API Guide
 * Base URL: https://<nas>:<port>/webapi/
 */

import { statSync } from "fs";
import { fetchWithLimit, uploadForm } from "./http";
import { log } from "./logger";
import { loadToken, storeToken, deleteToken } from "./credentials";

const SID_KEY = "synology_sid";

export interface SynologyConfig {
  url: string;       // e.g. "https://nyc-synology.example"
  port: string;      // e.g. "5001"
  username: string;  // Synology account
  password: string;  // loaded from keychain
}

function apiBase(config: SynologyConfig): string {
  return `${config.url.replace(/\/$/, "")}:${config.port}/webapi`;
}

// ── Session management ────────────────────────────────────────────────────────

export async function login(config: SynologyConfig): Promise<string> {
  const cached = await loadToken(SID_KEY);
  if (cached) return cached;

  const url =
    `${apiBase(config)}/auth.cgi` +
    `?api=SYNO.API.Auth&version=3&method=login` +
    `&account=${encodeURIComponent(config.username)}` +
    `&passwd=${encodeURIComponent(config.password)}` +
    `&session=FileStation&format=sid`;

  const res = await fetchWithLimit(url);
  const json = await res.json() as { success?: boolean; error?: { code?: unknown }; data?: { sid?: string } };
  if (!json.success) {
    throw new Error(`Synology login failed: error code ${json.error?.code}`);
  }

  const sid = json.data?.sid;
  if (!sid) throw new Error("Synology login failed: missing sid");
  try {
    await storeToken(SID_KEY, sid);
  } catch (e) {
    // SID caching is an optimisation only; the fresh sid is still returned.
    log.warn(`Could not cache Synology session: ${e instanceof Error ? e.message : String(e)}`);
  }
  return sid;
}

export async function logout(config: SynologyConfig): Promise<void> {
  const sid = await loadToken(SID_KEY);
  if (!sid) return;
  await fetchWithLimit(
    `${apiBase(config)}/auth.cgi?api=SYNO.API.Auth&version=1&method=logout&session=FileStation&_sid=${sid}`,
  ).catch(() => {/* best-effort */});
  await deleteToken(SID_KEY);
}

// ── Upload ────────────────────────────────────────────────────────────────────

export interface UploadProgress {
  bytesUploaded: number;
  totalBytes: number;
  percent: number;
}

/**
 * Upload a file to Synology using File Station upload API.
 * Uploads to a temporary filename first, then renames to final name.
 *
 * @param config      Synology connection + auth config
 * @param localPath   Local file to upload (snapshot)
 * @param shareName   Synology share name, e.g. "Design_Hot"
 * @param remotePath  Relative path within the share, e.g. "Walmart/2026/Spring/WallArt"
 * @param tempName    Temporary filename to upload as (e.g. "art.ai.__pop_uploading_abc.tmp")
 * @param finalName   Final filename after rename (e.g. "art.ai")
 * @param onProgress  Optional progress callback
 */
export async function uploadFile(
  config: SynologyConfig,
  localPath: string,
  shareName: string,
  remoteDir: string,
  tempName: string,
  finalName: string,
  onProgress?: (p: UploadProgress) => void,
): Promise<void> {
  const sid = await login(config);
  const totalBytes = statSync(localPath).size;
  const destFolder = `/${shareName}/${remoteDir}`.replace(/\/\//g, "/").replace(/\/$/, "");

  // Upload to temp filename
  log.info(`Uploading ${localPath} → ${destFolder}/${tempName}`);
  await uploadChunked(config, sid, localPath, destFolder, tempName, totalBytes, onProgress);

  // Rename temp → final
  log.info(`Renaming ${tempName} → ${finalName}`);
  await renameFile(config, sid, destFolder, tempName, finalName);
}

async function uploadChunked(
  config: SynologyConfig,
  sid: string,
  localPath: string,
  destFolder: string,
  destFilename: string,
  totalBytes: number,
  onProgress?: (p: UploadProgress) => void,
): Promise<void> {
  // Synology File Station supports multipart upload via SYNO.FileStation.Upload
  const uploadUrl = `${apiBase(config)}/entry.cgi`;

  onProgress?.({ bytesUploaded: 0, totalBytes, percent: 0 });
  let lastPercent = 0;

  const answer = await uploadForm({
    url: uploadUrl,
    headers: { Cookie: `id=${sid}` },
    fields: {
      api: "SYNO.FileStation.Upload",
      version: "2",
      method: "upload",
      path: destFolder,
      create_parents: "true",
      overwrite: "true",
      _sid: sid,
    },
    filePath: localPath,
    fileName: destFilename,
    fileSize: totalBytes,
    onBytesSent: (bytesUploaded) => {
      // 100 means the file server confirmed the upload, so stop at 99 until then.
      const percent = Math.min(99, Math.floor((bytesUploaded / totalBytes) * 100));
      if (percent === lastPercent) return;
      lastPercent = percent;
      onProgress?.({ bytesUploaded, totalBytes, percent });
    },
  });

  let json: { success?: boolean; error?: { code?: number } };
  try {
    json = JSON.parse(answer.body);
  } catch {
    throw new Error(`Synology upload failed: unexpected answer (${answer.status})`);
  }
  if (!json.success) {
    // Session may have expired — clear cached SID and let caller retry
    if (json.error?.code === 119 || json.error?.code === 105) {
      await deleteToken(SID_KEY);
    }
    throw new Error(`Synology upload failed: error code ${json.error?.code}`);
  }

  onProgress?.({ bytesUploaded: totalBytes, totalBytes, percent: 100 });
}

async function renameFile(
  config: SynologyConfig,
  sid: string,
  folder: string,
  oldName: string,
  newName: string,
): Promise<void> {
  const url = `${apiBase(config)}/entry.cgi`;
  const body = new URLSearchParams({
    api: "SYNO.FileStation.Rename",
    version: "2",
    method: "rename",
    path: JSON.stringify([`${folder}/${oldName}`]),
    name: JSON.stringify([newName]),
    _sid: sid,
  });

  const res = await fetchWithLimit(url, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  const json = await res.json() as { success?: boolean; error?: { code?: unknown } };
  if (!json.success) {
    throw new Error(`Synology rename failed: error code ${json.error?.code}`);
  }
}
