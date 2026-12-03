/**
 * Indra OCR provisioning for the Windows agent.
 *
 * Indra is a Python engine plus ONNX models installed OUTSIDE the shipped code
 * (same pins as scripts/windows-agent/install-service.ps1: indra-ocr 1.2.0,
 * models revision v1.2.0). The installer sets it once — OTA updates only swap
 * code — so a box installed before Indra existed, or one where the install
 * step could not run, silently degrades to tesseract.js forever.
 *
 * The agent therefore checks at startup and provisions itself when the engine
 * is missing or broken: fast path if the venv + models verify (model load),
 * full path otherwise (venv → pip → models → verify). The models directory is
 * passed to every verification process explicitly — a subprocess must never
 * depend on environment variables that only exist after it succeeds. Status is
 * reported on every heartbeat so the admin panel can show it.
 */
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { logger } from "./common/logger.js";

const execFileAsync = promisify(execFile);

export const INDRA_ROOT = "C:\\ProgramData\\PopDAM\\indra";
export const INDRA_PYTHON = `${INDRA_ROOT}\\Scripts\\python.exe`;
export const INDRA_MODELS = `${INDRA_ROOT}\\models`;
export const INDRA_PACKAGE_SPEC = "indra-ocr==1.2.0";
export const INDRA_MODEL_REVISION = "v1.2.0";
export const INDRA_PACKAGE_VERSION = INDRA_PACKAGE_SPEC.split("==")[1];
/** Written after a successful model download; a missing or different value forces reprovisioning. */
export const INDRA_REVISION_MARKER = ".indra-revision";

/** Long outputs (pip/tqdm) — execFile's default 1 MiB buffer is too small. */
const STEP_MAX_BUFFER = 32 * 1024 * 1024;
export const PROVISION_BUDGET_MS = 28 * 60_000;
const STEP_RESERVE_MS = 30_000;
const VERIFY_STEP_TIMEOUT_MS = 180_000;

export type IndraState = "ready" | "installing" | "missing" | "error";

export interface IndraStatus {
  state: IndraState;
  python: string | null;
  models_dir: string | null;
  detail: string | null;
  checked_at: string;
}

/** Pure decision used by checkIndra() and the tests. */
export function evaluateIndra(input: {
  envPython: string | null;
  pythonExists: boolean;
  modelsExists: boolean;
}): { state: "ready" | "missing"; detail: string | null } {
  if (!input.envPython) return { state: "missing", detail: "INDRA_OCR_PYTHON is not set" };
  if (!input.pythonExists) return { state: "missing", detail: `interpreter not found: ${input.envPython}` };
  if (!input.modelsExists) return { state: "missing", detail: "models directory is missing" };
  return { state: "ready", detail: null };
}

/** Model dir: a custom INDRA_OCR_MODEL_DIR wins; otherwise the default install path. */
export function resolveModelsDir(): string {
  return (process.env.INDRA_OCR_MODEL_DIR || "").trim() || INDRA_MODELS;
}

/** Interpreter: whatever the environment already points at, else the default install path. */
export function resolvePythonPath(): string {
  return (process.env.INDRA_OCR_PYTHON || "").trim() || INDRA_PYTHON;
}

/**
 * A finished install carries meta.json and at least one real model file — a
 * directory alone proves nothing, because snapshot_download creates it before
 * the first file lands and a timed-out download would otherwise look installed.
 */
export function hasModelFiles(modelsDir: string): boolean {
  if (!existsSync(join(modelsDir, "meta.json"))) return false;
  try {
    return readdirSync(modelsDir).some(
      (name) => name.endsWith(".onnx") && statSync(join(modelsDir, name)).size > 1_000_000,
    );
  } catch {
    return false;
  }
}

export function engineLooksComplete(
  modelsDir: string = resolveModelsDir(),
  pythonPath: string = resolvePythonPath(),
): boolean {
  return existsSync(pythonPath) && hasModelFiles(modelsDir);
}

/**
 * Embed a path as a Python string literal. JSON string syntax is a valid
 * Python string for every character a Windows path can hold, including `'`,
 * `"`, and newlines — never concatenate env-sourced paths into raw `r'...'`.
 */
export function pythonString(value: string): string {
  return JSON.stringify(value);
}

/** PowerShell single-quoted string (`''` escapes `'`) for `-Command` sources. */
export function powerShellString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Import AND load the model from an explicit directory. `model_dir()` alone
 * reads the environment (or the Hugging Face cache), which a fresh box does
 * not have yet — the directory must travel with the command itself.
 */
export function deepVerifyScript(modelsDir: string): string {
  const dir = pythonString(modelsDir.replace(/\\/g, "/"));
  return [
    "import importlib.metadata as m, pathlib, re;",
    `n = lambda s: re.sub(r"(\\.0+)+$", "", s.strip());`,
    `v = m.version("indra-ocr"); assert n(v) == n(${pythonString(INDRA_PACKAGE_VERSION)}), "indra-ocr " + v + " is not the pinned version";`,
    `r = (pathlib.Path(${dir}) / ${pythonString(INDRA_REVISION_MARKER)});`,
    `assert r.exists() and r.read_text().strip() == ${pythonString(INDRA_MODEL_REVISION)}, "models are not the pinned revision";`,
    `from indra_ocr import OrtOCR; OrtOCR(${dir}); print('indra-ok')`,
  ].join(" ");
}

export function checkIndra(): IndraStatus {
  const envPython = (process.env.INDRA_OCR_PYTHON || "").trim() || null;
  const models = resolveModelsDir();
  const modelsComplete = hasModelFiles(models);
  const verdict = evaluateIndra({
    envPython,
    pythonExists: envPython ? existsSync(envPython) : false,
    modelsExists: modelsComplete,
  });
  const detail =
    verdict.detail === "models directory is missing" && existsSync(models)
      ? "models are incomplete (partial download)"
      : verdict.detail;
  if (!envPython && existsSync(INDRA_PYTHON) && modelsComplete) {
    return {
      state: "missing",
      python: INDRA_PYTHON,
      models_dir: models,
      detail: "engine installed but INDRA_OCR_PYTHON is not set",
      checked_at: new Date().toISOString(),
    };
  }
  return {
    state: verdict.state,
    python: envPython,
    models_dir: models,
    detail,
    checked_at: new Date().toISOString(),
  };
}

/** System python for provisioning: PATH first (skipping the Store alias stub), then common locations. */
export async function findSystemPython(): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("where", ["python"], { windowsHide: true, timeout: 15_000 });
    const onPath = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !/WindowsApps/i.test(line))
      .find((line) => existsSync(line));
    if (onPath) return onPath;
  } catch {
    // `where` missing or no python on PATH — fall through to known locations.
  }
  const candidates = [
    "C:\\Program Files\\Python313\\python.exe",
    "C:\\Program Files\\Python312\\python.exe",
    "C:\\Program Files\\Python311\\python.exe",
    "C:\\Program Files (x86)\\Python311\\python.exe",
  ];
  return candidates.find((path) => existsSync(path)) ?? null;
}

/** Clip a step's timeout to the remaining provision budget (leaving 30 s reserve); null if < 30 s remains. */
export function stepTimeout(defaultMs: number, deadline: number, now: number = Date.now()): number | null {
  const available = deadline - now - STEP_RESERVE_MS;
  if (available <= 0 || defaultMs <= 0) return null;
  return Math.min(defaultMs, available);
}

/** Ordered provisioning steps — pure so tests can assert the pins without touching the network. */
export function provisionPlan(
  systemPython: string,
  modelsDir: string = INDRA_MODELS,
): Array<{ step: string; file: string; args: string[]; timeoutMs: number }> {
  const modelsDownload = [
    "from huggingface_hub import snapshot_download;",
    `snapshot_download('datalab-to/indra-ocr', revision='${INDRA_MODEL_REVISION}',`,
    "allow_patterns=['*.onnx','meta.json','lm.npz','lm_*.npz'],",
    "ignore_patterns=['math*.onnx','math_meta.json','model.safetensors'],",
    `local_dir=${pythonString(modelsDir.replace(/\\/g, "/"))});`,
    `import pathlib; (pathlib.Path(${pythonString(modelsDir.replace(/\\/g, "/"))}) / ${pythonString(INDRA_REVISION_MARKER)}).write_text(${pythonString(INDRA_MODEL_REVISION)})`,
  ].join(" ");
  return [
    { step: "venv", file: systemPython, args: ["-m", "venv", INDRA_ROOT], timeoutMs: 180_000 },
    { step: "package", file: INDRA_PYTHON, args: ["-m", "pip", "install", "--quiet", "--disable-pip-version-check", INDRA_PACKAGE_SPEC], timeoutMs: 420_000 },
    { step: "models", file: INDRA_PYTHON, args: ["-c", modelsDownload], timeoutMs: 840_000 },
    { step: "verify", file: INDRA_PYTHON, args: ["-c", deepVerifyScript(modelsDir)], timeoutMs: VERIFY_STEP_TIMEOUT_MS },
  ];
}

function failure(step: string, error: unknown): Error {
  const err = error as { message?: string; stderr?: unknown };
  const message = String(err?.message ?? error);
  const stderr = err?.stderr ? `: ${String(err.stderr).slice(-400)}` : "";
  return new Error(`Indra provisioning failed at ${step}: ${message}${stderr}`);
}

/** Best-effort persistence so the NEXT service start still finds the engine. */
async function persistMachineEnv(modelsDir: string): Promise<void> {
  const command =
    `[Environment]::SetEnvironmentVariable('INDRA_OCR_PYTHON',${powerShellString(INDRA_PYTHON)},'Machine'); ` +
    `[Environment]::SetEnvironmentVariable('INDRA_OCR_MODEL_DIR',${powerShellString(modelsDir)},'Machine')`;
  try {
    await execFileAsync("powershell.exe", ["-NoProfile", "-Command", command], { windowsHide: true, timeout: 30_000 });
  } catch (error) {
    // Non-fatal: this process already has the env it needs; a later install or
    // the installer can persist it. Log so the gap is visible in the log tail.
    logger.warn("Indra OCR: could not persist machine environment variables", { error: String((error as Error)?.message ?? error) });
  }
}

/** Point the running process at an engine. `force` overwrites a stale custom path (after a full install). */
function activateInProcess(modelsDir: string, pythonPath: string, force: boolean): void {
  if (force || !process.env.INDRA_OCR_PYTHON?.trim()) process.env.INDRA_OCR_PYTHON = pythonPath;
  process.env.INDRA_OCR_MODEL_DIR = modelsDir;
}

export type KillTreeExec = (
  file: string,
  args: string[],
  options: { windowsHide: boolean },
  cb: (error: Error | null) => void,
) => unknown;

/** Kill a child process and all its descendants (Windows `taskkill /T /F`; `SIGKILL` elsewhere). */
export function killTree(
  pid: number | undefined,
  opts: {
    platform?: NodeJS.Platform;
    exec?: KillTreeExec;
    killFallback?: (pid: number) => void;
  } = {},
): Promise<void> {
  if (!pid || pid <= 0) return Promise.resolve();
  const platform = opts.platform ?? process.platform;
  if (platform === "win32") {
    const exec: KillTreeExec =
      opts.exec ?? ((file, args, options, cb) => execFile(file, args, { ...options, timeout: 10_000 }, (err) => cb(err)));
    return new Promise((resolve) => {
      exec("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve());
    });
  }
  if (opts.killFallback) {
    opts.killFallback(pid);
  } else {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // process already exited
    }
  }
  return Promise.resolve();
}

function runStep(file: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;

    const child = execFile(
      file,
      args,
      { windowsHide: true, maxBuffer: STEP_MAX_BUFFER },
      (error, stdout, stderr) => {
        clearTimeout(timer);
        if (settled || timedOut) return;
        settled = true;
        if (error) {
          const err = error as Error & { stderr?: string };
          if (err.stderr === undefined && stderr) err.stderr = stderr;
          reject(err);
          return;
        }
        resolve({ stdout, stderr });
      },
    );

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      void killTree(child.pid, { killFallback: () => child.kill("SIGKILL") }).finally(() => {
        if (settled) return;
        settled = true;
        reject(Object.assign(new Error(`Command timed out after ${timeoutMs} ms`), { killed: true }));
      });
    }, timeoutMs);
  });
}

async function verifyInstall(
  modelsDir: string,
  pythonPath: string,
  timeoutMs: number = VERIFY_STEP_TIMEOUT_MS,
): Promise<void> {
  if (!existsSync(pythonPath)) throw new Error(`interpreter not found: ${pythonPath}`);
  if (!hasModelFiles(modelsDir)) {
    throw new Error("Indra models are incomplete (meta.json/model files missing)");
  }
  const { stdout } = await runStep(pythonPath, ["-c", deepVerifyScript(modelsDir)], timeoutMs);
  if (!stdout.includes("indra-ok")) throw new Error("Indra model load check produced no confirmation");
}

function errorMessage(error: unknown): string {
  return String((error as Error)?.message ?? error).slice(0, 300);
}

/**
 * Cross-process lock around provisioning.
 *
 * The tenant supervisor spawns one agent child per TENANTS entry and every
 * child provisions into the same C:\ProgramData\PopDAM\indra. A lock file
 * (rather than supervisor-owned provisioning) is used because it also covers
 * a restart overlapping a still-running provision and a stray second instance,
 * and because the supervisor must not grow an Indra dependency.
 */
export const LOCK_HEARTBEAT_MS = 30_000;
export const LOCK_STALE_MS = 2 * 60_000; // stale if no heartbeat for 2 min
const LOCK_DEAD_PID_GRACE_MS = 30_000;
// Waiter cap is 30 min (<=30-min rule). Live holders refresh every 30 s so
// healthy installs stay fresh while a hung or dead holder is detected in 2 min.
export const LOCK_WAIT_MS = 30 * 60_000;
const LOCK_POLL_MS = 2_000;

export function defaultLockPath(): string {
  return `${INDRA_ROOT}.provision.lock`;
}

export interface ProvisionLockInfo {
  pid: number;
  at: number;
  token?: string;
}

export function parseProvisionLock(raw: string): ProvisionLockInfo | null {
  try {
    const parsed = JSON.parse(raw) as { pid?: unknown; at?: unknown };
    if (typeof parsed?.pid === "number" && typeof parsed?.at === "number") {
      const token = (parsed as { token?: unknown }).token;
      return { pid: parsed.pid, at: parsed.at, ...(typeof token === "string" ? { token } : {}) };
    }
  } catch {
    // unparseable — treated as stale
  }
  return null;
}

/** EPERM means the process exists but belongs to another user — it is alive. */
export function defaultPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === "EPERM";
  }
}

export function isProvisionLockStale(
  info: ProvisionLockInfo | null,
  now: number,
  opts: { staleMs?: number; pidAlive?: (pid: number) => boolean } = {},
): boolean {
  const staleMs = opts.staleMs ?? LOCK_STALE_MS;
  const pidAlive = opts.pidAlive ?? defaultPidAlive;
  if (!info) return true; // unparseable or empty lock is stale
  if (now - info.at > staleMs) return true;
  if (now - info.at > LOCK_DEAD_PID_GRACE_MS && !pidAlive(info.pid)) return true;
  return false;
}

function tryCreateLock(lockPath: string, content: string): boolean {
  try {
    mkdirSync(dirname(lockPath), { recursive: true });
    writeFileSync(lockPath, content, { flag: "wx" });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/**
 * Refresh the lock's `at` timestamp while holding it. Returns false if the lock
 * disappeared or was stolen by another token (never overwrites a foreign lock).
 */
export function refreshProvisionLock(lockPath: string, info: ProvisionLockInfo): boolean {
  if (!info.token) return false;
  let raw = "";
  try {
    raw = readFileSync(lockPath, "utf8");
  } catch (error) {
    logger.warn("Indra OCR: provisioning lock missing during heartbeat — stopping refresh", {
      lockPath,
      error: String((error as Error)?.message ?? error),
    });
    return false;
  }
  const current = parseProvisionLock(raw);
  if (!current || current.token !== info.token) {
    logger.warn("Indra OCR: provisioning lock was stolen — stopping refresh", {
      lockPath,
      expectedToken: info.token,
      actualHolder: current,
    });
    return false;
  }
  try {
    writeFileSync(lockPath, JSON.stringify({ pid: info.pid, at: Date.now(), token: info.token }));
    return true;
  } catch (error) {
    logger.warn("Indra OCR: failed to refresh provisioning lock", {
      lockPath,
      error: String((error as Error)?.message ?? error),
    });
    return false;
  }
}

function removeLockIf(lockPath: string, matches: (taken: string) => boolean): boolean {
  const aside = `${lockPath}.${process.pid}.${randomUUID()}.del`;
  try {
    renameSync(lockPath, aside);
  } catch {
    return false; // already gone or taken by someone else
  }
  let taken = "";
  let readOk = false;
  try {
    taken = readFileSync(aside, "utf8");
    readOk = true;
  } catch {
    // unreadable — treat as not ours to keep
  }
  const matched = readOk && matches(taken);
  if (!matched) {
    try {
      linkSync(aside, lockPath);
    } catch {
      // a newer lock exists; the one we moved is superseded
    }
  }
  try {
    rmSync(aside, { force: true });
  } catch {
    // best effort
  }
  return matched;
}

/**
 * Remove the lock only if it still holds `expected`. A plain read-then-unlink
 * races: between the read and the unlink another process can steal the lock
 * and write its own, which the unlink would then destroy. Renaming is atomic,
 * so we move the file aside first and inspect what we actually took; if it is
 * not the content we judged, we put it back with a no-clobber link (which
 * fails if yet another holder has since created a fresh lock).
 * Returns true when the expected lock was removed.
 */
export function removeLockIfUnchanged(lockPath: string, expected: string): boolean {
  return removeLockIf(lockPath, (taken) => taken === expected);
}

function removeLockByToken(lockPath: string, token: string): boolean {
  return removeLockIf(lockPath, (taken) => parseProvisionLock(taken)?.token === token);
}

/** Acquire the provisioning lock (and keep it fresh with heartbeats). Returns a release function; throws on wait timeout. */
export async function acquireProvisionLock(
  options: {
    lockPath?: string;
    staleMs?: number;
    waitMs?: number;
    pollMs?: number;
    heartbeatMs?: number;
    pidAlive?: (pid: number) => boolean;
  } = {},
): Promise<() => void> {
  const lockPath = options.lockPath ?? defaultLockPath();
  const waitMs = options.waitMs ?? LOCK_WAIT_MS;
  const pollMs = options.pollMs ?? LOCK_POLL_MS;
  const heartbeatMs = options.heartbeatMs ?? LOCK_HEARTBEAT_MS;
  const deadline = Date.now() + waitMs;
  for (;;) {
    const info: ProvisionLockInfo = { pid: process.pid, at: Date.now(), token: randomUUID() };
    const mine = JSON.stringify(info);
    if (tryCreateLock(lockPath, mine)) {
      let timer: NodeJS.Timeout | null = null;
      if (heartbeatMs > 0) {
        timer = setInterval(() => {
          if (!refreshProvisionLock(lockPath, info)) {
            if (timer) clearInterval(timer);
            timer = null;
          }
        }, heartbeatMs);
        timer.unref();
      }
      return () => {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        removeLockByToken(lockPath, info.token!);
      };
    }
    let raw = "";
    try {
      raw = readFileSync(lockPath, "utf8");
    } catch {
      continue; // vanished between create and read — retry create
    }
    const existing = parseProvisionLock(raw);
    if (isProvisionLockStale(existing, Date.now(), { staleMs: options.staleMs, pidAlive: options.pidAlive })) {
      logger.warn("Indra OCR: stealing stale provisioning lock", { lockPath, holder: existing });
      removeLockIfUnchanged(lockPath, raw); // lost the race → loop and retry create
      continue;
    }
    if (Date.now() >= deadline) {
      throw new Error("another agent on this computer has been installing Indra for 30 minutes");
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/**
 * Status to report while any provisioning/verification is running. A startup
 * check that looked "ready" can still fall through to a full reprovision
 * (broken engine) — the panel must not keep saying ready during that window.
 */
export function beginProvisioningStatus(current: IndraStatus): IndraStatus {
  return {
    ...current,
    state: "installing",
    detail: current.state === "ready" ? "verifying" : (current.detail ?? "provisioning"),
    checked_at: new Date().toISOString(),
  };
}

/** Provision (or repair) Indra. Resolves with the resulting status; never rejects. */
export async function provisionIndra(onProgress?: (detail: string) => void): Promise<IndraStatus> {
  const startedAt = Date.now();
  const modelsDir = resolveModelsDir();
  let releaseLock: (() => void) | null = null;
  try {
    onProgress?.("waiting for provisioning lock");
    releaseLock = await acquireProvisionLock({ lockPath: defaultLockPath() });
    const deadline = Date.now() + PROVISION_BUDGET_MS;
    onProgress?.("provisioning");
    let needsFullInstall = !engineLooksComplete(modelsDir);
    if (!needsFullInstall) {
      try {
        const pythonPath = resolvePythonPath();
        logger.info("Indra OCR: engine already on disk — verifying before reuse", { pythonPath, modelsDir });
        onProgress?.("verifying");
        activateInProcess(modelsDir, pythonPath, false);
        const verifyTimeout = stepTimeout(VERIFY_STEP_TIMEOUT_MS, deadline);
        if (verifyTimeout === null) throw new Error("Indra provisioning ran out of time at verify");
        await verifyInstall(modelsDir, pythonPath, verifyTimeout);
      } catch (error) {
        // Present but broken (e.g. an interrupted download): reprovision —
        // snapshot_download re-fetches files whose size/hash does not match.
        logger.warn("Indra OCR: installed engine failed verification — reprovisioning", {
          error: errorMessage(error),
        });
        needsFullInstall = true;
      }
    }
    if (needsFullInstall) {
      const systemPython = await findSystemPython();
      if (!systemPython) {
        return {
          state: "missing",
          python: null,
          models_dir: modelsDir,
          detail: "no system Python found (install Python 3.11+ and restart the agent)",
          checked_at: new Date().toISOString(),
        };
      }
      logger.info("Indra OCR: provisioning engine", { systemPython, modelsDir });
      for (const { step, file, args, timeoutMs } of provisionPlan(systemPython, modelsDir)) {
        const remainingTimeout = stepTimeout(timeoutMs, deadline);
        if (remainingTimeout === null) {
          throw new Error(`Indra provisioning ran out of time at ${step}`);
        }
        logger.info(`Indra OCR: ${step}…`);
        onProgress?.(`installing (${step})`);
        try {
          await runStep(file, args, remainingTimeout);
        } catch (error) {
          throw failure(step, error);
        }
      }
      // Full install owns the default paths — overwrite whatever pointed at the broken engine.
      activateInProcess(modelsDir, INDRA_PYTHON, true);
      const verifyTimeout = stepTimeout(VERIFY_STEP_TIMEOUT_MS, deadline);
      if (verifyTimeout === null) {
        throw new Error("Indra provisioning ran out of time at verify");
      }
      onProgress?.("verifying");
      await verifyInstall(modelsDir, INDRA_PYTHON, verifyTimeout);
    }
    await persistMachineEnv(modelsDir);
    const status: IndraStatus = {
      state: "ready",
      python: resolvePythonPath(),
      models_dir: modelsDir,
      detail: null,
      checked_at: new Date().toISOString(),
    };
    logger.info("Indra OCR: ready", { elapsedMs: Date.now() - startedAt });
    return status;
  } catch (error) {
    const message = errorMessage(error);
    logger.error("Indra OCR: provisioning failed — falling back to tesseract.js", { error: message });
    return {
      state: "error",
      python: existsSync(resolvePythonPath()) ? resolvePythonPath() : null,
      models_dir: modelsDir,
      detail: message,
      checked_at: new Date().toISOString(),
    };
  } finally {
    releaseLock?.();
  }
}
