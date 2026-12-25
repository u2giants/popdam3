/**
 * SeaDrive installer mirror.
 *
 * Periodically (weekly) scrapes the official Seafile download page for the latest
 * SeaDrive (virtual-drive) client version, and — if it's newer than what we've
 * mirrored — downloads the macOS .pkg and Windows .msi and uploads them to our
 * DigitalOcean Spaces bucket. The pinned result is written to
 * admin_config.SEADRIVE_LATEST, which the PopDAM Downloads page reads so it only
 * ever offers the latest version, hosted by us.
 *
 * Spaces credentials are read from admin_config (DO_SPACES_*) — same source the
 * bridge agent uses — so no extra worker env vars are required.
 */

import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { db } from "../supabase.js";
import { logger } from "../logger.js";
import { asJson } from "../db-values.js";

const STORE_KEY = "SEADRIVE_LATEST";
const DOWNLOAD_PAGE = "https://www.seafile.com/en/download/";
const CHECK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // weekly
const SPACES_PREFIX = "seadrive";
const PAGE_FETCH_TIMEOUT_MS = 30_000;
const INSTALLER_FETCH_TIMEOUT_MS = 10 * 60 * 1000;
// In-process retry floor so a failed attempt (which never writes checked_at)
// does not re-launch on every worker tick.
const RETRY_COOLDOWN_MS = 60 * 60 * 1000;

export interface SeaDriveLatest {
  version: string;
  mac_url: string | null;
  win_url: string | null;
  source: { mac: string | null; win: string | null };
  mirrored: boolean;
  checked_at: string;
}

export interface SpacesCfg {
  key: string;
  secret: string;
  region: string;
  bucket: string;
  baseUrl: string;
}

export type ConfigSelect = (keys: string[]) => PromiseLike<{
  data: Array<{ key: string; value: unknown }> | null;
  error: { message: string } | null;
}>;

export async function readConfig<T = unknown>(
  keys: string[],
  select: ConfigSelect = (k) => db().from("admin_config").select("key, value").in("key", k),
): Promise<Record<string, T>> {
  const { data, error } = await select(keys);
  if (error) throw new Error(`admin_config read failed: ${error.message}`);
  const out: Record<string, T> = {};
  for (const row of data ?? []) out[row.key as string] = row.value as T;
  return out;
}

async function loadSpacesCfg(
  readCfg: <T = unknown>(keys: string[]) => Promise<Record<string, T>>,
): Promise<SpacesCfg | null> {
  const c = await readCfg<string>([
    "DO_SPACES_KEY", "DO_SPACES_SECRET", "DO_SPACES_REGION", "DO_SPACES_BUCKET", "DO_SPACES_BASE_URL",
  ]);
  if (!c.DO_SPACES_KEY || !c.DO_SPACES_SECRET || !c.DO_SPACES_BUCKET) return null;
  return {
    key: c.DO_SPACES_KEY,
    secret: c.DO_SPACES_SECRET,
    region: c.DO_SPACES_REGION || "nyc3",
    bucket: c.DO_SPACES_BUCKET,
    baseUrl: (c.DO_SPACES_BASE_URL || `https://${c.DO_SPACES_BUCKET}.${c.DO_SPACES_REGION}.digitaloceanspaces.com`).replace(/\/$/, ""),
  };
}

/** Parse the download page for the newest SeaDrive version + installer URLs. */
export function parseDownloadPage(html: string): { version: string; mac: string | null; win: string | null } | null {
  const urls = Array.from(
    html.matchAll(/https?:\/\/[^\s"'<>]*\/seadrive-(\d+\.\d+\.\d+)[^\s"'<>]*\.(pkg|msi)/gi),
  ).map((m) => ({ url: m[0], version: m[1], ext: m[2].toLowerCase() }));
  if (urls.length === 0) return null;

  // Highest semver wins.
  const cmp = (a: string, b: string) => {
    const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
    return 0;
  };
  const version = urls.map((u) => u.version).sort(cmp).at(-1)!;
  const forVersion = urls.filter((u) => u.version === version);
  return {
    version,
    mac: forVersion.find((u) => u.ext === "pkg")?.url ?? null,
    win: forVersion.find((u) => u.ext === "msi")?.url ?? null,
  };
}

export interface SpacesClient {
  send(command: HeadObjectCommand): Promise<{ ContentLength?: number }>;
  send(command: PutObjectCommand): Promise<unknown>;
}

/** Check whether an installer object already exists in Spaces with non-zero length. */
export async function objectExists(
  s3: Pick<SpacesClient, "send">,
  cfg: Pick<SpacesCfg, "bucket">,
  key: string,
): Promise<boolean> {
  try {
    const head = await s3.send(new HeadObjectCommand({ Bucket: cfg.bucket, Key: key }));
    return typeof head?.ContentLength === "number" && head.ContentLength > 0;
  } catch {
    // 404 / NotFound or missing HEAD permission — fall back to upload.
    return false;
  }
}

export async function mirrorOne(
  s3: SpacesClient,
  cfg: SpacesCfg,
  sourceUrl: string,
  ext: string,
  version: string,
  checkExists: typeof objectExists = objectExists,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const objectKey = `${SPACES_PREFIX}/seadrive-${version}.${ext}`;
  if (await checkExists(s3, cfg, objectKey)) {
    logger.info("seadrive-mirror: already mirrored", { objectKey });
    return `${cfg.baseUrl}/${objectKey}`;
  }

  const res = await fetchFn(sourceUrl, { signal: AbortSignal.timeout(INSTALLER_FETCH_TIMEOUT_MS) });
  if (!res.ok || !res.body) throw new Error(`download ${sourceUrl} failed (${res.status})`);
  // Stream the body straight into Spaces instead of buffering it whole (#199).
  // The abort signal above also bounds the streamed transfer.
  const length = Number(res.headers.get("content-length"));
  if (!Number.isFinite(length) || length <= 0) {
    await res.body.cancel().catch(() => {});
    throw new Error(`download ${sourceUrl} has no content-length; cannot stream upload`);
  }
  await s3.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: objectKey,
      Body: Readable.fromWeb(res.body as WebReadableStream),
      ContentLength: length,
      ACL: "public-read",
      ContentType: ext === "pkg" ? "application/octet-stream" : "application/x-msi",
    }),
  );
  logger.info("seadrive-mirror: uploaded", { objectKey, bytes: length });
  return `${cfg.baseUrl}/${objectKey}`;
}

export type InstallerUploader = (sourceUrl: string, ext: "pkg" | "msi", version: string) => Promise<string>;

/**
 * Mirror both platform installers. `mirrored` is true only when BOTH the macOS
 * .pkg and Windows .msi were found and uploaded (#200), so a partial result is
 * retried on the next run. A platform whose upload fails falls back to its
 * official URL.
 */
export async function mirrorInstallers(
  parsed: { version: string; mac: string | null; win: string | null },
  upload: InstallerUploader,
): Promise<{ macUrl: string | null; winUrl: string | null; mirrored: boolean }> {
  const one = async (src: string | null, ext: "pkg" | "msi"): Promise<{ url: string | null; ok: boolean }> => {
    if (!src) {
      logger.warn("seadrive-mirror: installer missing from download page", { ext, version: parsed.version });
      return { url: null, ok: false };
    }
    try {
      return { url: await upload(src, ext, parsed.version), ok: true };
    } catch (e) {
      logger.error("seadrive-mirror: upload failed; falling back to official URL", {
        ext,
        error: e instanceof Error ? e.message : String(e),
      });
      return { url: src, ok: false };
    }
  };
  const mac = await one(parsed.mac, "pkg");
  const win = await one(parsed.win, "msi");
  return { macUrl: mac.url, winUrl: win.url, mirrored: mac.ok && win.ok };
}

/**
 * Run at most weekly. Returns silently on any error — this is best-effort and
 * must never disrupt the bulk-operation loop. Only one run may be in flight at
 * a time: callers that stop waiting (operation-loop's dependency timeout) do
 * not cancel the run, so later ticks must not start a duplicate download.
 */
let inFlight: Promise<void> | null = null;
let nextAttemptAt = 0;

export type LatestUpsert = (row: {
  key: string;
  value: SeaDriveLatest;
  updated_at: string;
}) => PromiseLike<{ data?: unknown; error: { message: string } | null }>;

export type SaveReason = "record" | "checked_at";

/**
 * Persist the latest SeaDrive entry. Refuses to downgrade an existing mirrored
 * entry of the same version, catches both returned and thrown write errors,
 * logs the attempted and still-published versions, and returns false on failure
 * (#1100, #1166).
 */
export async function saveLatest(
  upsert: LatestUpsert,
  value: SeaDriveLatest,
  existing: SeaDriveLatest | null,
  now: string,
  reason: SaveReason = "record",
): Promise<boolean> {
  if (existing?.version === value.version && existing.mirrored && !value.mirrored) {
    logger.warn("seadrive-mirror: refusing to downgrade mirrored entry with unmirrored result", {
      attempted_version: value.version,
      published_version: existing.version,
      published_mirrored: existing.mirrored,
      reason,
    });
    return false;
  }

  let errorMessage: string | null = null;
  try {
    const res = await upsert({ key: STORE_KEY, value, updated_at: now });
    if (res?.error) {
      errorMessage = res.error.message;
    }
  } catch (e) {
    errorMessage = e instanceof Error ? e.message : String(e);
  }

  if (errorMessage !== null) {
    logger.error("seadrive-mirror: failed to save latest; previous entry still published", {
      attempted_version: value.version,
      published_version: existing?.version ?? null,
      published_mirrored: existing?.mirrored ?? null,
      reason,
      error: errorMessage,
    });
    return false;
  }
  return true;
}

/** Backwards-compatible alias for `saveLatest`. */
export const recordLatest = saveLatest;

export function maybeMirrorSeaDrive(): Promise<void> {
  if (inFlight) return Promise.resolve();
  if (Date.now() < nextAttemptAt) return Promise.resolve();
  nextAttemptAt = Date.now() + RETRY_COOLDOWN_MS;
  inFlight = runMirror().finally(() => { inFlight = null; });
  return inFlight;
}

export interface RunMirrorDeps {
  readConfig: <T = unknown>(keys: string[]) => Promise<Record<string, T>>;
  upsertLatest: LatestUpsert;
  fetchPage: (url: string, init?: RequestInit) => Promise<Response>;
  createS3: (cfg: SpacesCfg) => SpacesClient;
  mirrorOneFn: typeof mirrorOne;
  now: () => number;
}

function defaultS3(cfg: SpacesCfg): SpacesClient {
  return new S3Client({
    region: cfg.region,
    endpoint: `https://${cfg.region}.digitaloceanspaces.com`,
    credentials: { accessKeyId: cfg.key, secretAccessKey: cfg.secret },
    forcePathStyle: false,
  });
}

export async function runMirrorWith(overrides: Partial<RunMirrorDeps> = {}): Promise<void> {
  const readCfg = overrides.readConfig ?? readConfig;
  const upsert = overrides.upsertLatest ?? ((row) => db().from("admin_config").upsert({ ...row, value: asJson(row.value) }, { onConflict: "key" }));
  const fetchPage = overrides.fetchPage ?? fetch;
  const createS3 = overrides.createS3 ?? defaultS3;
  const mirrorOneImpl = overrides.mirrorOneFn ?? mirrorOne;
  const nowMs = overrides.now ?? Date.now;

  try {
    let existingMap: Record<string, SeaDriveLatest>;
    try {
      existingMap = await readCfg<SeaDriveLatest>([STORE_KEY]);
    } catch (e) {
      logger.error("seadrive-mirror: settings unreadable; skipping run", {
        error: e instanceof Error ? e.message : String(e),
      });
      return;
    }

    const existing = existingMap[STORE_KEY];
    if (existing?.checked_at) {
      const age = nowMs() - new Date(existing.checked_at).getTime();
      if (age >= 0 && age < CHECK_INTERVAL_MS) return; // throttled
    }

    const pageRes = await fetchPage(DOWNLOAD_PAGE, { signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS) });
    if (!pageRes.ok) {
      logger.warn("seadrive-mirror: download page fetch failed", { status: pageRes.status });
      return;
    }
    const parsed = parseDownloadPage(await pageRes.text());
    if (!parsed) {
      logger.warn("seadrive-mirror: could not parse a SeaDrive version from the page");
      return;
    }

    const now = new Date(nowMs()).toISOString();
    const alreadyCurrent = existing?.version === parsed.version && existing?.mirrored;
    if (alreadyCurrent) {
      // Same version already mirrored — just bump checked_at.
      await saveLatest(upsert, { ...existing, checked_at: now }, existing, now, "checked_at");
      return;
    }

    const cfg = await loadSpacesCfg(readCfg);
    let macUrl: string | null = parsed.mac;
    let winUrl: string | null = parsed.win;
    let mirrored = false;

    if (cfg) {
      const s3 = createS3(cfg);
      ({ macUrl, winUrl, mirrored } = await mirrorInstallers(parsed, (src, ext, version) =>
        mirrorOneImpl(s3, cfg, src, ext, version),
      ));
    } else {
      logger.warn("seadrive-mirror: Spaces config missing; recording official URLs only");
    }

    const value: SeaDriveLatest = {
      version: parsed.version,
      mac_url: macUrl,
      win_url: winUrl,
      source: { mac: parsed.mac, win: parsed.win },
      mirrored,
      checked_at: now,
    };
    const saved = await saveLatest(upsert, value, existing ?? null, now, "record");
    if (!saved) return;
    logger.info("seadrive-mirror: recorded latest", { version: parsed.version, mirrored });
  } catch (e) {
    logger.error("seadrive-mirror: unexpected error", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

async function runMirror(): Promise<void> {
  return runMirrorWith();
}
