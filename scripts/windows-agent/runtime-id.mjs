#!/usr/bin/env node
/**
 * Fingerprint of everything the Windows agent runs on that a self-update does NOT
 * replace (#2184): the Node version, the locked runtime packages, and the bundled
 * @popdam/path-filters source. Development-only packages and the agent's own version
 * are left out, so a normal code release keeps the same value.
 *
 *   node scripts/windows-agent/runtime-id.mjs                prints the id
 *   node scripts/windows-agent/runtime-id.mjs --write FILE   also writes the installed record
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function computeRuntimeId({ nodeVersion, lock, sources }) {
  const packages = Object.entries(lock.packages)
    .filter(([name, entry]) => name !== "" && entry.dev !== true)
    .map(([name, entry]) => [name, entry.version ?? null, entry.integrity ?? null])
    .sort(([a], [b]) => (a < b ? -1 : 1));
  if (!/^\d+\.\d+\.\d+$/.test(nodeVersion)) throw new Error(`Invalid Node version: ${nodeVersion}`);
  if (packages.length === 0) throw new Error("The lockfile lists no runtime packages");
  // Windows checkouts may convert line endings; the id must not depend on that.
  const files = sources.map((text) => text.replace(/\r\n/g, "\n"));
  return createHash("sha256").update(JSON.stringify([nodeVersion, packages, files])).digest("hex");
}

export function readRepositoryRuntime() {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const nodeVersion = read("apps/windows-agent/.node-version").trim();
  const runtimeId = computeRuntimeId({
    nodeVersion,
    lock: JSON.parse(read("apps/windows-agent/package-lock.json")),
    sources: ["index.ts", "path-rules.generated.ts", "package.json"].map((file) => read(`packages/path-filters/${file}`)),
  });
  return { runtime_id: runtimeId, node_version: nodeVersion };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const runtime = readRepositoryRuntime();
  if (process.argv[2] === "--write") writeFileSync(process.argv[3], `${JSON.stringify(runtime)}\n`);
  console.log(runtime.runtime_id);
}
