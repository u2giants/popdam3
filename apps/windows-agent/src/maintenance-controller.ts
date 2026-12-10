/**
 * Maintenance lease controller for the Windows render host (EDGE-ALIEN).
 *
 * Issues one short maintenance lease that the running agent honours
 * (see maintenance-lease.ts): it stops starting new work, and once it is
 * idle and the backend has confirmed the command deferral it writes a
 * trusted zero-work receipt. The lease expires on its own; work resumes.
 *
 * Run from an elevated administrator shell on the host:
 *   "C:\Program Files\PopDAM\WindowsAgent\node.exe" dist\maintenance-controller.js --seconds 180
 *
 * It ships inside dist/, which only SYSTEM and Administrators can modify.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import path from "node:path";
import { currentCommandDeferral, type Lease } from "./maintenance-lease";

export const LEASE_HOST = "EDGE-ALIEN";
export const MAX_LEASE_SECONDS = 290; // agent rejects leases more than 300 s ahead
export const MIN_LEASE_SECONDS = 60; // long enough for a heartbeat round trip

export function parseLeaseSeconds(raw: string | undefined): number {
  const seconds = raw === undefined ? 180 : Number(raw);
  if (!Number.isInteger(seconds) || seconds < MIN_LEASE_SECONDS || seconds > MAX_LEASE_SECONDS) {
    throw new Error(`--seconds must be a whole number from ${MIN_LEASE_SECONDS} to ${MAX_LEASE_SECONDS}`);
  }
  return seconds;
}

export function buildLease(now: number, seconds: number, host: string, nonce: string): Lease {
  if (host.toUpperCase() !== LEASE_HOST) throw new Error(`This controller only issues leases on ${LEASE_HOST} (this host is ${host})`);
  if (!/^[a-f0-9]{32}$/.test(nonce)) throw new Error("Invalid nonce");
  return { nonce, host: LEASE_HOST, expires_at: now + parseLeaseSeconds(String(seconds)) * 1000 };
}

/** True while a lease is unexpired; unreadable input counts as active (fail closed). */
export function leaseStillActive(raw: string, now: number): boolean {
  try {
    const lease = JSON.parse(raw) as Partial<Lease>;
    return typeof lease.expires_at !== "number" || lease.expires_at > now;
  } catch { return true; }
}

export function receiptMatches(raw: string, nonce: string): boolean {
  try {
    const r = JSON.parse(raw);
    return r.nonce === nonce && r.host === LEASE_HOST && r.idle === true && r.active_jobs === 0 && r.in_flight === 0;
  } catch { return false; }
}

const ADMINS = "*S-1-5-32-544";
const SYSTEM = "*S-1-5-18";
const USERS = "*S-1-5-32-545";

function icacls(...args: string[]) {
  execFileSync("icacls.exe", args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15_000 });
}

function assertElevated() {
  const groups = execFileSync("whoami.exe", ["/groups"], { encoding: "utf8", timeout: 10_000 });
  if (!groups.includes("S-1-16-12288") && !groups.includes("S-1-16-16384")) {
    throw new Error("Run this from an elevated administrator shell");
  }
}

function assertPlainDirectory(dir: string) {
  const st = lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`Refusing linked or non-directory path: ${dir}`);
}

/** Creates the control folder: Administrators own it; only SYSTEM and Administrators may write. */
function ensureControlRoot(root: string) {
  for (const dir of [root, path.join(root, "receipts")]) {
    if (!existsSync(dir)) mkdirSync(dir);
    assertPlainDirectory(dir);
  }
  icacls(root, "/setowner", ADMINS, "/T", "/C", "/Q");
  icacls(root, "/inheritance:r", "/grant:r", `${SYSTEM}:(OI)(CI)F`, `${ADMINS}:(OI)(CI)F`, `${USERS}:(OI)(CI)RX`, "/Q");
  icacls(path.join(root, "receipts"), "/reset", "/T", "/C", "/Q");
}

function log(event: string, detail: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...detail }));
}

async function main() {
  const args = process.argv.slice(2);
  const i = args.indexOf("--seconds");
  const seconds = parseLeaseSeconds(i >= 0 ? args[i + 1] : undefined);
  if (process.platform !== "win32") throw new Error("Windows only");
  assertElevated();

  const root = path.join(process.env.ProgramData || "C:\\ProgramData", "PopDAM-managed-controller");
  const requestFile = path.join(root, "maintenance-request.json");
  const receiptFile = path.join(root, "receipts", "maintenance-idle.json");
  ensureControlRoot(root);

  if (existsSync(requestFile) && leaseStillActive(readFileSync(requestFile, "utf8"), Date.now())) {
    throw new Error("A maintenance lease is already active; wait for it to expire");
  }

  const lease = buildLease(Date.now(), seconds, hostname(), randomBytes(16).toString("hex"));
  const pending = path.join(root, `maintenance-request-${lease.nonce}.new`);
  writeFileSync(pending, JSON.stringify(lease), { flag: "wx" });
  icacls(pending, "/setowner", ADMINS, "/Q");
  renameSync(pending, requestFile);

  // Prove the agent's own trust check accepts what was written.
  const accepted = currentCommandDeferral();
  if (accepted?.nonce !== lease.nonce) {
    rmSync(requestFile, { force: true });
    throw new Error("The agent's trust check rejected the lease; it was withdrawn");
  }
  log("lease_issued", { nonce: lease.nonce, host: lease.host, expires_at: new Date(lease.expires_at).toISOString(), seconds });

  let receipt: unknown = null;
  while (Date.now() < lease.expires_at) {
    if (receipt === null && existsSync(receiptFile)) {
      const raw = readFileSync(receiptFile, "utf8");
      if (receiptMatches(raw, lease.nonce)) {
        receipt = JSON.parse(raw);
        log("idle_receipt", { receipt });
      }
    }
    await new Promise((r) => setTimeout(r, 2_000));
  }

  rmSync(requestFile, { force: true });
  log("lease_expired", { nonce: lease.nonce, idle_receipt: receipt !== null });
  if (receipt === null) process.exitCode = 2;
}

if (require.main === module) {
  main().catch((error) => {
    log("failed", { error: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  });
}
