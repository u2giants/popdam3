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
import { posix } from "path";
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

  // The password goes in the body: an address ends up in logs and error messages.
  const res = await fetchWithLimit(`${apiBase(config)}/auth.cgi`, {
    method: "POST",
    body: new URLSearchParams({
      api: "SYNO.API.Auth",
      version: "3",
      method: "login",
      account: config.username,
      passwd: config.password,
      session: "FileStation",
      format: "sid",
    }),
  });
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
 * Upload a file with the File Station upload API, replacing the file that is there.
 *
 * It goes up under its own name: the file server keeps the old file until the
 * whole upload has arrived and then swaps it in one step, so the file is never
 * missing or half written, and sending it again does no harm. A rename cannot do
 * this: File Station refuses a name that already exists (#2528).
 *
 * @param config      Synology connection + auth config
 * @param localPath   Local file to upload (snapshot)
 * @param shareName   Synology shared folder
 * @param remotePath  Path of the file inside the shared folder
 * @param onProgress  Optional progress callback
 */
export async function uploadFile(
  config: SynologyConfig,
  localPath: string,
  shareName: string,
  remotePath: string,
  onProgress?: (p: UploadProgress) => void,
): Promise<void> {
  const sid = await login(config);
  const totalBytes = statSync(localPath).size;
  const destination = posix.join("/", shareName, remotePath.replace(/\\/g, "/"));

  log.info(`Uploading ${localPath} → ${destination}`);
  await uploadChunked(config, sid, localPath, posix.dirname(destination), posix.basename(destination), totalBytes, onProgress);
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
