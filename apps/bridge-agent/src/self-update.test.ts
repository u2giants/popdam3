/**
 * Issue 2039: what the remote update does and reports, seen from outside the program.
 * The real agent runs against a stand-in server, with the real updater program beside it and a
 * stand-in Docker. The reports are those of 1.17.24, when the bridge still did this itself.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { createUpdater } from "../../bridge-updater/src/updater.ts";

const IMAGE = "ghcr.io/u2giants/popdam-bridge:stable";
const PATH_FILTERS = new URL("../../../packages/path-filters/index.ts", import.meta.url).href;
const PRELOAD = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from "node:module";
  registerHooks({ resolve: (name, context, next) => {
    const found = next(name === "@popdam/path-filters" ? "${PATH_FILTERS}" : name, context);
    return found.url.startsWith("${new URL(".", PATH_FILTERS).href}") ? { ...found, format: "module-typescript" } : found;
  } });
`)}`;

type Report = Record<string, unknown>;
/** Runs the agent, gives it one update command on its first check-in, and returns what it did. */
async function runAgent(t: TestContext, command: "check_update" | "apply_update", options: {
  folder: string;
  until: (seen: { reports: Report[] }) => boolean;
  updaterDir?: string;
}) {
  const reports: Report[] = [];
  let checkIns = 0;
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const { action, ...fields } = JSON.parse(body || "{}");
      if (action === "report-update-status") reports.push(fields);
      const reply = action === "heartbeat" && checkIns++ === 0 ? { ok: true, commands: { [command]: true } } : { ok: true, agent_id: "agent-1" };
      response.setHeader("content-type", "application/json").end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, ["--import", "tsx", "--import", PRELOAD, join(import.meta.dirname, "index.ts")], {
    cwd: join(import.meta.dirname, ".."),
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: options.folder, TMP: options.folder, TMPDIR: options.folder,
      POPDAM_SERVER_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, AGENT_KEY: "test",
      POPDAM_DATA_FILE: join(options.folder, "agent-config.json"), SCAN_ROOTS: options.folder, NAS_CONTAINER_MOUNT_ROOT: options.folder,
      ...(options.updaterDir && { POPDAM_UPDATER_DIR: options.updaterDir }),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  child.stderr!.on("data", (chunk) => { output += chunk; });
  const exited = new Promise((resolve) => child.on("exit", resolve));
  t.after(async () => { child.kill("SIGKILL"); await exited; server.closeAllConnections(); server.close(); });
  while (!options.until({ reports })) {
    if (child.exitCode !== null || t.signal.aborted) assert.fail(`exit ${child.exitCode}, ${JSON.stringify(reports)}\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  // Anything it would still say or do after the expected end is part of the behaviour.
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(child.exitCode, null, "the agent keeps running");
  return reports;
}

function projectFolder(t: TestContext, withCompose = true): string {
  const folder = mkdtempSync(join(tmpdir(), "popdam-update-")).replaceAll("\\", "/");
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  if (withCompose) writeFileSync(`${folder}/docker-compose.yml`, "services: {}\n");
  return folder;
}

/** Replaces each `*_at` value by "time", after checking that it is one. */
const withoutTimes = (report: Report) => Object.fromEntries(Object.entries(report).map(([key, value]) => {
  if (!key.endsWith("_at")) return [key, value];
  assert.ok(typeof value === "string" && !Number.isNaN(Date.parse(value)), `${key} is a time`);
  return [key, "time"];
}));

const composeLabels = (folder: string) => ({
  "com.docker.compose.project": "popdam", "com.docker.compose.service": "bridge-agent", "com.docker.compose.project.working_dir": folder,
});
const STARTED = { status: "updating", started_at: "time", container_id: hostname() };
const failure = (error: string) => ({ status: "failed", error, started_at: "time", failed_at: "time" });

describe("remote update through the updater container", { concurrency: 4 }, () => {
  /** The real updater program with a stand-in Docker, in a loop like its own. `fail` is the docker verb that goes wrong. */
  function startUpdater(t: TestContext, folder: string, options: { fail?: string; latest?: string } = {}) {
    const updaterDir = `${folder}/updater`;
    for (const part of ["request", "status"]) mkdirSync(`${updaterDir}/${part}`, { recursive: true });
    const calls: string[][] = [];
    const labels = composeLabels(folder);
    const updater = createUpdater({
      requestFile: `${updaterDir}/request/request.json`, statusFile: `${updaterDir}/status/status.json`,
      projectDir: folder, bridge: "popdam-bridge", self: "updater", log: () => {},
      docker: async (args) => {
        calls.push(args);
        if (args[0] === options.fail) throw new Error(`Command failed: docker ${args[0]} (test)`);
        if (args[0] !== "inspect") return "";
        if (args[3] === "{{json .}}") return JSON.stringify({ Id: "abc", Image: "sha256:updater", Config: { Labels: labels }, Mounts: [{ Source: folder, Destination: folder }] });
        return args[1] === IMAGE ? options.latest ?? "sha256:new" : "sha256:old";
      },
    });
    const timer = setInterval(() => { void updater.poll(); }, 50);
    t.after(() => clearInterval(timer));
    return { updaterDir, calls };
  }
  // First, because it waits the full 30 seconds while the others run beside it.
  test("an updater that does not answer is reported, and its request is withdrawn", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const updaterDir = `${folder}/updater`;
    mkdirSync(`${updaterDir}/request`, { recursive: true });
    const reports = await runAgent(t, "apply_update", { folder, updaterDir, until: ({ reports }) => reports.length > 1 });
    assert.deepEqual(reports.map(withoutTimes), [STARTED, failure("The updater is not answering. Check that the popdam-bridge-updater container is running.")]);
    assert.deepEqual(readdirSync(`${updaterDir}/request`), []);
  });

  for (const [name, latest, available] of [["finds a newer image", "sha256:new", true], ["finds nothing newer", "sha256:old", false]] as const) {
    test(`a check ${name}`, { timeout: 60_000 }, async (t) => {
      const folder = projectFolder(t);
      const { updaterDir } = startUpdater(t, folder, { latest });
      const reports = await runAgent(t, "check_update", { folder, updaterDir, until: ({ reports }) => reports.length > 0 });
      assert.deepEqual(reports.map(withoutTimes), [{
        current_digest: "sha256:old", latest_digest: latest, update_available: available, checked_tag: "stable", checked_at: "time",
      }]);
    });
  }

  test("a check reports a failed pull", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const { updaterDir } = startUpdater(t, folder, { fail: "pull" });
    const reports = await runAgent(t, "check_update", { folder, updaterDir, until: ({ reports }) => reports.length > 0 });
    assert.deepEqual(reports.map(withoutTimes), [{ error: "Command failed: docker pull (test)", update_available: false, checked_at: "time" }]);
  });

  test("an update says it started and leaves the rest to the updater", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const { updaterDir, calls } = startUpdater(t, folder);
    const reports = await runAgent(t, "apply_update", { folder, updaterDir, until: ({ reports }) => reports.length > 0 && calls.some(([verb]) => verb === "run") });
    assert.deepEqual(reports.map(withoutTimes), [STARTED]);
    assert.equal(calls.filter(([verb]) => verb === "run").length, 1);
  });

  const failures: Array<[name: string, options: { fail?: string; compose?: boolean }, reports: Report[]]> = [
    ["Docker cannot be reached", { fail: "version" }, [
      STARTED, failure("Docker socket not accessible — ensure /var/run/docker.sock is mounted in docker-compose.yml. Error: Command failed: docker version (test)"),
    ]],
    ["the pull fails", { fail: "pull" }, [STARTED, failure("docker pull failed: Command failed: docker pull (test)")]],
    ["the Compose run fails", { fail: "run" }, [
      STARTED, failure("docker compose recreation failed; current container was left recoverable: Command failed: docker run (test)"),
    ]],
    ["there is no Compose file", { compose: false }, [
      STARTED, failure("No Compose file found; self-update stopped without replacing the running container"),
    ]],
  ];
  for (const [name, options, expected] of failures) {
    test(`an update reports a failure and leaves the bridge running when ${name}`, { timeout: 60_000 }, async (t) => {
      const folder = projectFolder(t, options.compose);
      const { updaterDir } = startUpdater(t, folder, options);
      const reports = await runAgent(t, "apply_update", { folder, updaterDir, until: ({ reports }) => reports.at(-1)?.status === "failed" });
      assert.deepEqual(reports.map(withoutTimes), expected);
    });
  }

  test("an installation without the updater says what to do", { timeout: 60_000 }, async (t) => {
    const reports = await runAgent(t, "apply_update", { folder: projectFolder(t), until: ({ reports }) => reports.length > 1 });
    assert.deepEqual(reports.map(withoutTimes), [STARTED, failure("This installation has no updater container. Install the current docker-compose.yml (docs/deployment.md, Bridge Agent Deployment).")]);
  });
});
