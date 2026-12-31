/** Moved out of index.ts (#234) — pure move, no behavior change. */
import type { DirEntry } from "../common/agent-contract.js";
import { stat, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import * as api from "../api-client.js";
import { config } from "../config.js";
import { logger } from "../common/logger.js";

// ── Path Test Handler ────────────────────────────────────────────

export async function handlePathTest(cmd: { request_id: string; container_mount_root: string; scan_roots: string[] }) {
  logger.info("Path test requested", { requestId: cmd.request_id });

  let mountRootValid = false;
  try {
    const s = await stat(cmd.container_mount_root);
    mountRootValid = s.isDirectory();
  } catch { /* not found */ }

  const scanRootResults: Array<{ path: string; valid: boolean; file_count?: number; error?: string }> = [];
  for (const root of cmd.scan_roots) {
    try {
      const s = await stat(root);
      if (!s.isDirectory()) {
        scanRootResults.push({ path: root, valid: false, error: "exists but is not a directory" });
        continue;
      }
      const entries = await readdir(root);
      scanRootResults.push({ path: root, valid: true, file_count: entries.length });
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      scanRootResults.push({ path: root, valid: false, error: code === "ENOENT" ? "not found" : code === "EACCES" ? "permission denied" : String(e) });
    }
  }

  await api.reportPathTest(cmd.request_id, {
    mount_root_valid: mountRootValid,
    scan_root_results: scanRootResults,
  });

  logger.info("Path test completed", { mountRootValid, scanRootResults });
}

async function isInsideAllowedRoots(target: string, roots: Array<string | undefined>): Promise<boolean> {
  const resolved = await realpath(target);
  for (const root of roots) {
    if (!root) continue;
    const base = await realpath(root).catch(() => null);
    if (!base) continue;
    const rel = path.relative(base, resolved);
    if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) return true;
  }
  return false;
}

export async function handleDirBrowse(cmd: { request_id: string; path: string }) {
  const target = cmd.path.trim();
  logger.info("Dir browse requested", { requestId: cmd.request_id, path: target });

  let entries: DirEntry[];
  try {
    if (!target) {
      // Empty path → list scan roots
      const scanRootsCfg = config.scanRoots ?? [];
      entries = await Promise.all(
        scanRootsCfg.map(async (root: string) => {
          try {
            const s = await stat(root);
            return { name: root, is_dir: s.isDirectory() };
          } catch {
            return { name: root, is_dir: true };
          }
        })
      );
    } else {
      if (!(await isInsideAllowedRoots(target, [config.nasContainerMountRoot, ...(config.scanRoots ?? [])]))) {
        return api.reportDirBrowse(cmd.request_id, target, [], "Path is outside the configured NAS roots");
      }
      const rawEntries = await readdir(target, { withFileTypes: true });
      entries = await Promise.all(
        rawEntries.map(async (e) => {
          const entry: DirEntry = { name: e.name, is_dir: e.isDirectory() };
          if (!e.isDirectory()) {
            try {
              const s = await stat(`${target}/${e.name}`);
              entry.size = s.size;
              entry.modified = s.mtime.toISOString();
            } catch { /* skip */ }
          }
          return entry;
        })
      );
    }
  } catch (e) {
    const msg = (e as NodeJS.ErrnoException).message ?? String(e);
    logger.warn("Dir browse failed", { path: target, error: msg });
    return api.reportDirBrowse(cmd.request_id, target, [], "Unable to list the requested directory");
  }

  await api.reportDirBrowse(cmd.request_id, target, entries);
  logger.info("Dir browse completed", { path: target, count: entries.length });
}
