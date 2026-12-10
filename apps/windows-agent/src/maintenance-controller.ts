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
import { existsSync, readFileSync } from "node:fs";
import { execFile, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { hostname } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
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

export function receiptMatches(raw: string, nonce: string): boolean {
  try {
    const r = JSON.parse(raw);
    return r.nonce === nonce && r.host === LEASE_HOST && r.idle === true && r.active_jobs === 0 && r.in_flight === 0;
  } catch { return false; }
}

function assertElevated() {
  const groups = execFileSync("whoami.exe", ["/groups"], { encoding: "utf8", timeout: 10_000 });
  if (!groups.includes("S-1-16-12288") && !groups.includes("S-1-16-16384")) {
    throw new Error("Run this from an elevated administrator shell");
  }
}

// Windows PowerShell uses the .NET Framework overload that supplies the security
// descriptor to CreateDirectory itself. The mutex covers the entire transaction
// and Windows releases it if its owning process dies.
const LEASE_TRANSACTION = String.raw`
$ErrorActionPreference = 'Stop'
$root = $env:POPDAM_LEASE_ROOT
$lease = $env:POPDAM_LEASE_JSON | ConvertFrom-Json
$admin = [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$system = [Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$trusted = @($admin.Value, $system.Value)
$directoryAcl = [Security.AccessControl.DirectorySecurity]::new()
$directoryAcl.SetSecurityDescriptorSddlForm('O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FRFX;;;BU)')

Add-Type @'
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class LeaseDirectory {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern SafeFileHandle CreateFile(string path, uint access, uint share,
        System.IntPtr security, uint disposition, uint flags, System.IntPtr template);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool MoveFileEx(string source, string destination, uint flags);
}
'@

function Assert-ControlEntry($item, [bool]$isRoot = $false) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw "Refusing reparse point: $($item.FullName)"
    }
    if (!$item.PSIsContainer -and $item.LinkType -eq 'HardLink') {
        throw "Refusing hard link: $($item.FullName)"
    }
    $acl = Get-Acl -LiteralPath $item.FullName
    $descriptor = [Security.AccessControl.RawSecurityDescriptor]::new($acl.GetSecurityDescriptorBinaryForm(), 0)
    if ($descriptor.Owner.Value -notin $trusted -or $null -eq $descriptor.DiscretionaryAcl) {
        throw "Untrusted owner or missing ACL: $($item.FullName)"
    }
    if ($isRoot -and (!$item.PSIsContainer -or !$acl.AreAccessRulesProtected)) {
        throw "Expected a control directory with a protected ACL: $root"
    }
    $read = [int][Security.AccessControl.FileSystemRights]::ReadAndExecute -bor
        [int][Security.AccessControl.FileSystemRights]::Synchronize
    foreach ($ace in $descriptor.DiscretionaryAcl) {
        if ($ace -isnot [Security.AccessControl.CommonAce] -or $ace.IsCallback) {
            throw "Unexpected ACL entry: $($item.FullName)"
        }
        if ($ace.AceQualifier -eq 'AccessAllowed' -and $ace.SecurityIdentifier.Value -notin $trusted -and
            ($ace.AccessMask -band (-bnot $read))) {
            throw "Untrusted write access: $($item.FullName)"
        }
    }
    if ($item.PSIsContainer) {
        foreach ($child in Get-ChildItem -LiteralPath $item.FullName -Force) {
            Assert-ControlEntry $child
        }
    }
}

$mutexAcl = [Security.AccessControl.MutexSecurity]::new()
foreach ($sid in @($admin, $system)) {
    $mutexAcl.AddAccessRule([Security.AccessControl.MutexAccessRule]::new($sid, 'FullControl', 'Allow'))
}
$created = $false
$mutex = [Threading.Mutex]::new($false, 'Global\PopDAMMaintenanceLease', [ref]$created, $mutexAcl)
try {
    $locked = $false
    try { $locked = $mutex.WaitOne(10000) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'Timed out waiting for the maintenance controller' }
    try {
        for ($parent = [IO.Directory]::GetParent($root); $null -ne $parent; $parent = $parent.Parent) {
            if ([IO.File]::GetAttributes($parent.FullName) -band [IO.FileAttributes]::ReparsePoint) {
                throw "Refusing reparse point: $($parent.FullName)"
            }
        }
        if ($env:POPDAM_LEASE_ACTION -eq 'issue') {
            $null = [IO.Directory]::CreateDirectory($root, $directoryAcl)
        }

        # Open the directory itself, without following reparse points or sharing
        # delete access, so it cannot be replaced during validation and use.
        $handle = [LeaseDirectory]::CreateFile($root, 0x80, 1, [IntPtr]::Zero, 3, 0x02200000, [IntPtr]::Zero)
        try {
            if ($handle.IsInvalid) { throw "Cannot open control directory: $root" }
            Assert-ControlEntry (Get-Item -LiteralPath $root -Force) $true
            $receipts = Join-Path $root 'receipts'
            $request = Join-Path $root 'maintenance-request.json'

            if ($env:POPDAM_LEASE_ACTION -eq 'remove') {
                if ([IO.File]::Exists($request)) {
                    $current = [IO.File]::ReadAllText($request) | ConvertFrom-Json
                    if ($current.nonce -ceq $lease.nonce) { [IO.File]::Delete($request) }
                }
            } else {
                if ([IO.File]::Exists($request)) {
                    $current = [IO.File]::ReadAllText($request) | ConvertFrom-Json
                    if (($current.expires_at -isnot [long] -and $current.expires_at -isnot [int] -and
                        $current.expires_at -isnot [double]) -or
                        $current.expires_at -gt [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) {
                        throw 'A maintenance lease is already active; wait for it to expire'
                    }
                }

                $null = [IO.Directory]::CreateDirectory($receipts, $directoryAcl)
                $pending = Join-Path $root "maintenance-request-$($lease.nonce).new"
                $fileAcl = [Security.AccessControl.FileSecurity]::new()
                $fileAcl.SetSecurityDescriptorSddlForm('O:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FRFX;;;BU)')
                $stream = [IO.FileStream]::new($pending, 'CreateNew', 'Write', 'None', 4096, 'None', $fileAcl)
                try {
                    try {
                        $bytes = [Text.Encoding]::UTF8.GetBytes($env:POPDAM_LEASE_JSON)
                        $stream.Write($bytes, 0, $bytes.Length)
                    } finally { $stream.Dispose() }
                    # MOVEFILE_REPLACE_EXISTING publishes the complete file in one rename.
                    if (![LeaseDirectory]::MoveFileEx($pending, $request, 1)) {
                        throw [ComponentModel.Win32Exception]::new([Runtime.InteropServices.Marshal]::GetLastWin32Error())
                    }
                } finally { [IO.File]::Delete($pending) }
            }
        } finally { $handle.Dispose() }
    } finally { $mutex.ReleaseMutex() }
} finally { $mutex.Dispose() }
`;

const run = promisify(execFile);

export async function changeLease(root: string, lease: Lease, action: "issue" | "remove"): Promise<void> {
  try {
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", LEASE_TRANSACTION], {
      env: { ...process.env, POPDAM_LEASE_ROOT: root, POPDAM_LEASE_JSON: JSON.stringify(lease), POPDAM_LEASE_ACTION: action },
      timeout: 25_000,
      windowsHide: true,
    });
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr?.trim();
    if (stderr) throw new Error(stderr);
    throw error;
  }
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
  const receiptFile = path.join(root, "receipts", "maintenance-idle.json");
  const lease = buildLease(Date.now(), seconds, hostname(), randomBytes(16).toString("hex"));
  await changeLease(root, lease, "issue");

  // Prove the agent's own trust check accepts what was written.
  const accepted = currentCommandDeferral();
  if (accepted?.nonce !== lease.nonce) {
    await changeLease(root, lease, "remove");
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

  await changeLease(root, lease, "remove");
  log("lease_expired", { nonce: lease.nonce, idle_receipt: receipt !== null });
  if (receipt === null) process.exitCode = 2;
}

if (require.main === module) {
  main().catch((error) => {
    log("failed", { error: error instanceof Error ? error.message : String(error) });
    process.exitCode = 1;
  });
}
