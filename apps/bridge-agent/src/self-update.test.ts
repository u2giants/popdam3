/**
 * Issue 2039: what the remote update does and reports, seen from outside the program.
 * The real agent runs against a stand-in server; its `docker` calls are answered here.
 * The first part was written against 1.17.24, before any change to the update code. The second
 * part expects the same reports when the separate updater container does the work.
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
  import { registerHooks, syncBuiltinESMExports } from "node:module";
  import childProcess from "node:child_process";
  import { promisify } from "node:util";
  registerHooks({ resolve: (name, context, next) => {
    const found = next(name === "@popdam/path-filters" ? "${PATH_FILTERS}" : name, context);
    return found.url.startsWith("${new URL(".", PATH_FILTERS).href}") ? { ...found, format: "module-typescript" } : found;
  } });
  const real = childProcess.execFile;
  const answers = JSON.parse(process.env.TEST_DOCKER);
  const fake = (...args) => real(...args);
  fake[promisify.custom] = async (file, args = []) => {
    if (file === "hostname") return { stdout: "abc123def456\\n", stderr: "" };
    if (file !== "docker") return promisify(real)(file, args);
    process.send({ docker: args });
    const line = args.join(" ");
    const answer = answers.find(([start]) => line.startsWith(start));
    if (!answer) throw new Error("unexpected docker call: " + line);
    if (answer[1] === null) throw new Error("Command failed: docker " + args[0] + " (test)");
    return { stdout: answer[1], stderr: "" };
  };
  childProcess.execFile = fake;
  syncBuiltinESMExports();
  process.channel?.unref();
`)}`;

type Report = Record<string, unknown>;
/** The answer to a docker call that starts with the given text; null makes it fail. */
type Answers = Array<[start: string, stdout: string | null]>;

/** Runs the agent, gives it one update command on its first check-in, and returns what it did. */
async function runAgent(t: TestContext, command: "check_update" | "apply_update", answers: Answers, options: {
  folder: string;
  until: (seen: { reports: Report[]; docker: string[][] }) => boolean;
  updaterDir?: string;
}) {
  const reports: Report[] = [];
  const docker: string[][] = [];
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
      TEST_DOCKER: JSON.stringify(answers), ...(options.updaterDir && { POPDAM_UPDATER_DIR: options.updaterDir }),
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  child.stderr!.on("data", (chunk) => { output += chunk; });
  child.on("message", (message: { docker: string[] }) => { docker.push(message.docker); });
  const exited = new Promise((resolve) => child.on("exit", resolve));
  t.after(async () => { child.kill("SIGKILL"); await exited; server.closeAllConnections(); server.close(); });
  while (!options.until({ reports, docker })) {
    if (child.exitCode !== null || t.signal.aborted) assert.fail(`exit ${child.exitCode}, ${JSON.stringify({ reports, docker })}\n${output}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  // Anything it would still say or do after the expected end is part of the behaviour.
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(child.exitCode, null, "the agent keeps running");
  return { reports, docker };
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

const REACHABLE: Answers = [["version", "27.0.0\n"], ["pull", ""]];
const container = (folder: string, labels: Record<string, string>): Answers => [
  [`inspect abc123def456 --format {{index .Config.Labels "com.docker.compose.project.working_dir"}}`, `${labels["com.docker.compose.project.working_dir"] ?? ""}\n`],
  ["inspect abc123def456 --format {{json .HostConfig.Binds}}", "[]\n"],
  ["inspect abc123def456 --format {{json .}}", JSON.stringify({ Config: { Labels: labels }, Mounts: [{ Source: folder, Destination: "/app/compose" }] })],
];
const composeLabels = (folder: string) => ({
  "com.docker.compose.project": "popdam", "com.docker.compose.service": "bridge-agent", "com.docker.compose.project.working_dir": folder,
});
const STARTED = { status: "updating", started_at: "time", container_id: "abc123def456" };
const failure = (error: string) => ({ status: "failed", error, started_at: "time", failed_at: "time" });

describe("remote update with the Docker socket in the bridge", { concurrency: 4 }, () => {
  for (const [name, latest, available] of [["finds a newer image", "sha256:new", true], ["finds nothing newer", "sha256:old", false]] as const) {
    test(`a check ${name}`, { timeout: 60_000 }, async (t) => {
      const { reports, docker } = await runAgent(t, "check_update", [
        ["pull", ""], ["inspect abc123def456", "sha256:old\n"], [`inspect ${IMAGE}`, `${latest}\n`],
      ], { folder: projectFolder(t), until: ({ reports }) => reports.length > 0 });
      assert.deepEqual(reports.map(withoutTimes), [{
        current_digest: "sha256:old", latest_digest: latest, update_available: available, checked_tag: "stable", checked_at: "time",
      }]);
      assert.deepEqual(docker[0], ["pull", IMAGE, "--quiet"]);
      assert.equal(docker.length, 3, "nothing is replaced by a check");
    });
  }

  test("a check reports a failed pull", { timeout: 60_000 }, async (t) => {
    const { reports } = await runAgent(t, "check_update", [["pull", null]], { folder: projectFolder(t), until: ({ reports }) => reports.length > 0 });
    assert.deepEqual(reports.map(withoutTimes), [{ error: "Command failed: docker pull (test)", update_available: false, checked_at: "time" }]);
  });

  test("an update pulls, then starts one detached Compose run under the original project name", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const { reports, docker } = await runAgent(t, "apply_update", [...REACHABLE, ...container(folder, composeLabels(folder)), ["run", "id\n"]], {
      folder, until: ({ docker }) => docker.some(([verb]) => verb === "run"),
    });
    // The old bridge says nothing more: the new one's check-in is the proof of success.
    assert.deepEqual(reports.map(withoutTimes), [STARTED]);
    assert.deepEqual(docker.filter(([verb]) => verb === "pull"), [["pull", IMAGE]]);
    const run = docker.find(([verb]) => verb === "run")!;
    assert.match(run[4], /^popdam-bridge-updater-\d+$/);
    assert.deepEqual([...run.slice(0, 4), ...run.slice(5, -1)], [
      "run", "-d", "--rm", "--name",
      "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", `${folder}:${folder}:ro`, "--entrypoint", "sh", IMAGE, "-c",
    ]);
    const compose = "docker compose -p 'popdam' -f 'docker-compose.yml'";
    assert.deepEqual(run.at(-1)!.split("\n").slice(0, 5), [
      "set -u",
      `cd '${folder}' || exit 1`,
      `${compose} config --quiet || exit 1`,
      `owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' 'abc123def456' 2>/dev/null || true)"`,
      `if [ "$owner" = 'popdam' ]; then exec ${compose} up -d --force-recreate; fi`,
    ]);
  });

  const failures: Array<[name: string, answers: (folder: string) => Answers, reports: Report[], compose?: boolean]> = [
    ["Docker cannot be reached", () => [["version", null]], [
      failure("Docker socket not accessible — ensure /var/run/docker.sock is mounted in docker-compose.yml. Error: Command failed: docker version (test)"),
    ]],
    ["the pull fails", () => [["version", "27.0.0\n"], ["pull", null]], [
      STARTED, failure("docker pull failed: Command failed: docker pull (test)"),
    ]],
    ["the Compose run cannot start", (folder) => [...REACHABLE, ...container(folder, composeLabels(folder)), ["run", null]], [
      STARTED, failure("docker compose recreation failed; current container was left recoverable: Command failed: docker run (test)"),
    ]],
    ["there is no Compose file", (folder) => [...REACHABLE, ...container(folder, {})], [
      STARTED, failure("No Compose file found; self-update stopped without replacing the running container"),
    ], false],
  ];
  for (const [name, answers, expected, compose] of failures) {
    test(`an update reports a failure and leaves the bridge running when ${name}`, { timeout: 60_000 }, async (t) => {
      const folder = projectFolder(t, compose);
      const { reports, docker } = await runAgent(t, "apply_update", answers(folder), {
        folder, until: ({ reports }) => reports.at(-1)?.status === "failed",
      });
      assert.deepEqual(reports.map(withoutTimes), expected);
      assert.ok(!docker.some(([verb]) => ["rm", "stop", "rename", "kill"].includes(verb)), "the running bridge is not touched");
    });
  }
});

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
  const started = { ...STARTED, container_id: hostname() };

  // First, because it waits the full 30 seconds while the others run beside it.
  test("an updater that does not answer is reported, and its request is withdrawn", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const updaterDir = `${folder}/updater`;
    mkdirSync(`${updaterDir}/request`, { recursive: true });
    const { reports } = await runAgent(t, "apply_update", [], { folder, updaterDir, until: ({ reports }) => reports.length > 1 });
    assert.deepEqual(reports.map(withoutTimes), [started, failure("The updater is not answering. Check that the popdam-bridge-updater container is running.")]);
    assert.deepEqual(readdirSync(`${updaterDir}/request`), []);
  });

  for (const [name, latest, available] of [["finds a newer image", "sha256:new", true], ["finds nothing newer", "sha256:old", false]] as const) {
    test(`a check ${name}`, { timeout: 60_000 }, async (t) => {
      const folder = projectFolder(t);
      const { updaterDir } = startUpdater(t, folder, { latest });
      const { reports, docker } = await runAgent(t, "check_update", [], { folder, updaterDir, until: ({ reports }) => reports.length > 0 });
      assert.deepEqual(reports.map(withoutTimes), [{
        current_digest: "sha256:old", latest_digest: latest, update_available: available, checked_tag: "stable", checked_at: "time",
      }]);
      assert.deepEqual(docker, [], "the bridge itself never calls docker");
    });
  }

  test("a check reports a failed pull", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const { updaterDir } = startUpdater(t, folder, { fail: "pull" });
    const { reports } = await runAgent(t, "check_update", [], { folder, updaterDir, until: ({ reports }) => reports.length > 0 });
    assert.deepEqual(reports.map(withoutTimes), [{ error: "Command failed: docker pull (test)", update_available: false, checked_at: "time" }]);
  });

  test("an update says it started and leaves the rest to the updater", { timeout: 60_000 }, async (t) => {
    const folder = projectFolder(t);
    const { updaterDir, calls } = startUpdater(t, folder);
    const { reports, docker } = await runAgent(t, "apply_update", [], { folder, updaterDir, until: ({ reports }) => reports.length > 0 && calls.some(([verb]) => verb === "run") });
    assert.deepEqual(reports.map(withoutTimes), [started]);
    assert.equal(calls.filter(([verb]) => verb === "run").length, 1);
    assert.deepEqual(docker, [], "the bridge itself never calls docker");
  });

  const failures: Array<[name: string, options: { fail?: string; compose?: boolean }, reports: Report[]]> = [
    ["Docker cannot be reached", { fail: "version" }, [
      started, failure("Docker socket not accessible — ensure /var/run/docker.sock is mounted in docker-compose.yml. Error: Command failed: docker version (test)"),
    ]],
    ["the pull fails", { fail: "pull" }, [started, failure("docker pull failed: Command failed: docker pull (test)")]],
    ["the Compose run fails", { fail: "run" }, [
      started, failure("docker compose recreation failed; current container was left recoverable: Command failed: docker run (test)"),
    ]],
    ["there is no Compose file", { compose: false }, [
      started, failure("No Compose file found; self-update stopped without replacing the running container"),
    ]],
  ];
  for (const [name, options, expected] of failures) {
    test(`an update reports a failure and leaves the bridge running when ${name}`, { timeout: 60_000 }, async (t) => {
      const folder = projectFolder(t, options.compose);
      const { updaterDir } = startUpdater(t, folder, options);
      const { reports } = await runAgent(t, "apply_update", [], { folder, updaterDir, until: ({ reports }) => reports.at(-1)?.status === "failed" });
      assert.deepEqual(reports.map(withoutTimes), expected);
    });
  }
});
