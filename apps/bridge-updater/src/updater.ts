/**
 * Updates the PopDAM bridge container, and nothing else (#2039).
 *
 * The bridge opens design files, so it no longer holds the Docker socket. It asks for an
 * update by writing a request file; this program does the work and writes a status file.
 * Each side can only read the other's folder. A request can say "check" or "apply" and
 * nothing more: image, container and service are fixed here.
 */
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export const IMAGE = "ghcr.io/u2giants/popdam-bridge:stable";
const SERVICE = "bridge-agent";
const COMPOSE_FILES = ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"];

/** An older request is not carried out: the bridge has stopped waiting for it. */
const REQUEST_MAX_AGE_MS = 60_000;
const REQUEST_MAX_BYTES = 1_000;
const QUICK_TIMEOUT_MS = 30_000;
const PULL_TIMEOUT_MS = 240_000;
const COMPOSE_TIMEOUT_MS = 300_000;
const ERROR_MAX_CHARS = 1_500;

export interface UpdateStatus {
  /** The request this is about; null when the request could not be read. */
  id: string | null;
  state: "working" | "done" | "failed";
  updated_at: string;
  error?: string;
  /** After a check. */
  current_digest?: string;
  latest_digest?: string;
}

interface UpdateRequest {
  id: string;
  action: "check" | "apply";
  requested_at: string;
}

export interface UpdaterOptions {
  /** Runs the Docker client and returns what it printed. */
  docker: (args: string[], timeoutMs: number) => Promise<string>;
  requestFile: string;
  statusFile: string;
  /** Where this container sees the folder of the Compose file. */
  projectDir: string;
  /** Container name of the bridge. */
  bridge: string;
  /** This container's own id. */
  self: string;
  log: (message: string, details?: Record<string, unknown>) => void;
}

/** The bridge may be in someone else's hands: no links, no pipes, no large files. */
function readRequestFile(path: string): string | null {
  let file: number;
  try {
    file = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : "";
  }
  try {
    const info = fstatSync(file);
    return info.isFile() && info.size <= REQUEST_MAX_BYTES ? readFileSync(file, "utf8") : "";
  } finally {
    closeSync(file);
  }
}

/** Reads the three known fields; anything else in the request is ignored. */
function parseRequest(text: string): UpdateRequest | null {
  try {
    const { id, action, requested_at } = JSON.parse(text);
    const valid = typeof id === "string" && /^[0-9a-f-]{36}$/.test(id) &&
      (action === "check" || action === "apply") &&
      typeof requested_at === "string" && !Number.isNaN(Date.parse(requested_at));
    return valid ? { id, action, requested_at } : null;
  } catch {
    return null;
  }
}

/** What went wrong, without the command line, which can hold the whole Compose script. */
function reason(error: unknown): string {
  const { stderr, message } = error as { stderr?: string; message: string };
  return (stderr?.trim() || message).slice(-ERROR_MAX_CHARS);
}

const quote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;

export function createUpdater(options: UpdaterOptions) {
  const { docker, projectDir, bridge, self, log } = options;
  /** The last request text dealt with, good or bad. */
  let seen: string | null = null;
  /** A request made before this moment came in during another update and is dropped. */
  let freeSince = 0;

  function writeStatus(status: Omit<UpdateStatus, "updated_at">) {
    const next = `${options.statusFile}.new`;
    writeFileSync(next, JSON.stringify({ ...status, updated_at: new Date().toISOString() } satisfies UpdateStatus));
    renameSync(next, options.statusFile);
  }

  function lastStatus(): UpdateStatus | null {
    try {
      return JSON.parse(readFileSync(options.statusFile, "utf8"));
    } catch {
      return null;
    }
  }

  const inspect = async (name: string, format: string) => (await docker(["inspect", name, "--format", format], QUICK_TIMEOUT_MS)).trim();

  async function check() {
    await docker(["pull", IMAGE, "--quiet"], PULL_TIMEOUT_MS);
    return { current_digest: await inspect(bridge, "{{.Image}}"), latest_digest: await inspect(IMAGE, "{{.Id}}") };
  }

  async function apply() {
    try {
      await docker(["pull", IMAGE], PULL_TIMEOUT_MS);
    } catch (e) {
      throw new Error(`docker pull failed: ${reason(e)}`);
    }
    // Never replace the bridge without its Compose file: that loses its settings (KNOWN_QUIRKS #26).
    const composeFile = COMPOSE_FILES.find((name) => existsSync(`${projectDir}/${name}`));
    if (!composeFile) throw new Error("No Compose file found; self-update stopped without replacing the running container");
    try {
      await recreate(composeFile);
    } catch (e) {
      throw new Error(`docker compose recreation failed; current container was left recoverable: ${reason(e)}`);
    }
  }

  /**
   * Compose must see the project folder under its real path on the NAS and use the original
   * project name, or it creates a second bridge. A one-shot container from this same image
   * does that, so the work also survives a restart of this one.
   */
  async function recreate(composeFile: string) {
    const [own, current] = await Promise.all([self, bridge].map(async (name) => JSON.parse(await inspect(name, "{{json .}}"))));
    const hostDir: string | undefined = own.Mounts?.find((mount: { Destination: string }) => mount.Destination === projectDir)?.Source;
    if (!hostDir) throw new Error(`the project folder is not mounted at ${projectDir}`);
    const project: string = current.Config?.Labels?.["com.docker.compose.project"]
      || own.Config?.Labels?.["com.docker.compose.project"]
      || hostDir.split("/").filter(Boolean).pop();
    const id = quote(current.Id);
    const parked = quote(`${bridge}-preupdate`);
    const compose = `docker compose -p ${quote(project)} -f ${quote(composeFile)}`;
    // Only the bridge: recreating this updater here would stop it half-way.
    const up = `${compose} up -d --force-recreate --no-deps ${SERVICE}`;
    const script = [
      "set -u",
      `cd ${quote(hostDir)} || exit 1`,
      `${compose} config --quiet || exit 1`,
      `owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' ${id} 2>/dev/null || true)"`,
      `if [ "$owner" = ${quote(project)} ]; then exec ${up}; fi`,
      // Not made by Compose: set it aside, and put it back if Compose fails.
      `docker rm -f ${parked} >/dev/null 2>&1 || true`,
      `docker rename ${id} ${parked} || exit 1`,
      `docker stop -t 30 ${id} || true`,
      `if ${up}; then docker rm ${id}; exit 0; fi`,
      `echo "compose up failed; restoring previous container" >&2`,
      `docker rm -f ${quote(bridge)} >/dev/null 2>&1 || true`,
      `docker rename ${id} ${quote(bridge)}`,
      `docker start ${id}`,
      "exit 1",
    ].join("\n");
    log("Recreating the bridge", { project, compose_file: composeFile });
    await docker([
      "run", "--rm", "--sig-proxy=false", "--network", "none",
      "--name", `${bridge}-updater-${Date.now()}`,
      "-v", "/var/run/docker.sock:/var/run/docker.sock",
      "-v", `${hostDir}:${hostDir}:ro`,
      "--entrypoint", "sh",
      own.Image, "-c", script,
    ], COMPOSE_TIMEOUT_MS);
  }

  async function handle(request: UpdateRequest) {
    log("Update request accepted", { id: request.id, action: request.action });
    try {
      try {
        await docker(["version", "--format", "{{.Server.Version}}"], QUICK_TIMEOUT_MS);
      } catch (e) {
        throw new Error(`Docker socket not accessible — ensure /var/run/docker.sock is mounted in docker-compose.yml. Error: ${reason(e)}`);
      }
      writeStatus({ id: request.id, state: "working" });
      const digests = request.action === "check" ? await check() : await apply();
      writeStatus({ id: request.id, state: "done", ...digests });
      log("Update request done", { id: request.id });
    } catch (e) {
      log("Update request failed", { id: request.id, error: reason(e) });
      writeStatus({ id: request.id, state: "failed", error: reason(e) });
    } finally {
      freeSince = Date.now();
    }
  }

  return {
    /** Call once: closes a request that a restart of this container cut off. */
    start() {
      log("Bridge updater started", { image: IMAGE, bridge });
      const last = lastStatus();
      if (last?.state === "working") {
        writeStatus({ id: last.id, state: "failed", error: "The updater restarted before the update finished" });
      }
    },

    /** Looks for a new request and carries it out. One at a time: the caller waits for the end. */
    async poll() {
      const text = readRequestFile(options.requestFile);
      if (text === null || text === seen) return;
      seen = text;
      const request = parseRequest(text);
      if (!request) {
        log("Refused an update request that could not be read");
        writeStatus({ id: null, state: "failed", error: "The updater could not read the update request" });
        return;
      }
      const requestedAt = Date.parse(request.requested_at);
      const old = Math.abs(Date.now() - requestedAt) > REQUEST_MAX_AGE_MS || requestedAt < freeSince;
      if (old || request.id === lastStatus()?.id) {
        log("Skipped an old update request", { id: request.id });
        return;
      }
      await handle(request);
    },
  };
}
