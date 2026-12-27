/**
 * Proves the remote update with real Docker and the real images' own names (#2039):
 *
 *   sudo env "PATH=$PATH" CI=true node apps/bridge-updater/e2e/run.mjs
 *
 * For a throwaway Linux machine only, such as a CI runner: it makes that machine take a
 * registry of its own for ghcr.io, and creates /volume1. Before it, build the bridge program
 * (`npm run build` in apps/bridge-agent). It needs no secrets and reaches no PopDAM server.
 *
 * The bridges are today's published image with the program of this checkout laid over it, so
 * the slow parts of that image need no building.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, chownSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

if (process.platform !== "linux" || process.getuid() !== 0 || process.env.CI !== "true") throw new Error("For a throwaway Linux machine, as root, with CI=true");

// Claim a fresh test volume before any host changes. Never reuse an existing NAS tree.
mkdirSync("/volume1");

const REPO = join(import.meta.dirname, "../../..");
const BRIDGE = "ghcr.io/u2giants/popdam-bridge:stable";
const UPDATER = "ghcr.io/u2giants/popdam-bridge-updater:stable";
const PROJECT = "/volume1/docker/popdam";
const DESIGNS = "/volume1/mac";
const work = mkdtempSync(join(tmpdir(), "bridge-e2e-"));

function run(command, args, { fails = false, cwd } = {}) {
  const result = spawnSync(command, args, { encoding: "utf8", cwd, maxBuffer: 50 * 1024 * 1024 });
  if (!fails && result.status !== 0) throw new Error(`${command} ${args.join(" ")}\n${result.stdout}${result.stderr}`);
  return fails ? result.status !== 0 : result.stdout.trim();
}
const docker = (...args) => run("docker", args);
/** Also forgets the last check-in, so that only the bridge started here can be the next one seen. */
function compose(...args) {
  lastCheckIn = null;
  return run("docker", ["compose", "-p", "popdam", ...args], { cwd: PROJECT });
}
const inspect = (name) => JSON.parse(docker("inspect", name))[0];
const step = (text) => console.log(`\n== ${new Date().toISOString().slice(11, 19)} ${text}`);

async function until(what, check, seconds = 90) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
    const found = check();
    if (found) return found;
  }
  throw new Error(`not seen within ${seconds} seconds: ${what}`);
}

// ── A stand-in for the PopDAM server ────────────────────────────
const reports = [];
let command = null;
let lastCheckIn = null;
const server = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => { body += chunk; });
  request.on("end", () => {
    const { action, ...fields } = JSON.parse(body || "{}");
    const reply = { ok: true, agent_id: "agent-1" };
    if (action === "report-update-status") reports.push(fields);
    if (action === "heartbeat") {
      lastCheckIn = { build: fields.version_info?.build_sha, at: Date.now() };
      if (command) reply.commands = { [command]: true };
      command = null;
    }
    response.setHeader("content-type", "application/json").end(JSON.stringify(reply));
  });
});
await new Promise((resolve) => server.listen(0, "0.0.0.0", resolve));

/** Like the button: the running bridge gets the command on its next check-in, at most 30 seconds later. */
function press(button) {
  reports.length = 0;
  lastCheckIn = null;
  command = button;
}
const runs = (build) => until(`a check-in from build ${build}`, () => lastCheckIn?.build === build);
const reported = (status) => until(`the report "${status}"`, () => reports.find((report) => report.status === status));

// ── Images ──────────────────────────────────────────────────────
step("get today's published bridge and build the updater");
docker("pull", "--quiet", BRIDGE);
docker("pull", "--quiet", "registry:2");
docker("tag", BRIDGE, "e2e/published");
docker("build", "--quiet", "-t", UPDATER, join(REPO, "apps/bridge-updater"));

/** Publishes a bridge as :stable. The dist folder is this checkout's; "published" leaves the image's own. */
function publish(build, { program = "checkout", entrypoint } = {}) {
  const context = mkdtempSync(join(work, "image-"));
  writeFileSync(join(context, "build-info.json"), JSON.stringify({ build_sha: build, image_tag: build }));
  if (program === "checkout") cpSync(join(REPO, "apps/bridge-agent/dist"), join(context, "dist"), { recursive: true });
  writeFileSync(join(context, "Dockerfile"), [
    "FROM e2e/published",
    program === "checkout" ? "COPY dist /app/dist" : "",
    "COPY build-info.json /app/build-info.json",
    entrypoint ? `ENTRYPOINT ${JSON.stringify(entrypoint)}` : "",
  ].join("\n"));
  docker("build", "--quiet", "-t", `e2e/${build}`, context);
  docker("tag", `e2e/${build}`, BRIDGE);
  docker("push", "--quiet", BRIDGE);
  // Only the registry has it as :stable now, as on the NAS before an update.
  docker("rmi", BRIDGE);
}

step("stand in for ghcr.io");
run("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=ghcr.io", "-addext", "subjectAltName=DNS:ghcr.io",
  "-keyout", join(work, "key.pem"), "-out", join(work, "cert.pem")]);
mkdirSync("/etc/docker/certs.d/ghcr.io", { recursive: true });
cpSync(join(work, "cert.pem"), "/etc/docker/certs.d/ghcr.io/ca.crt");
if (!readFileSync("/etc/hosts", "utf8").includes("ghcr.io")) appendFileSync("/etc/hosts", "\n127.0.0.1 ghcr.io\n");
docker("run", "-d", "--name", "e2e-registry", "-p", "443:443", "-v", `${work}:/certs:ro`, "-e", "REGISTRY_HTTP_ADDR=0.0.0.0:443",
  "-e", "REGISTRY_HTTP_TLS_CERTIFICATE=/certs/cert.pem", "-e", "REGISTRY_HTTP_TLS_KEY=/certs/key.pem", "registry:2");
await until("the registry", () => !run("curl", ["-sf", "--cacert", join(work, "cert.pem"), "https://ghcr.io/v2/"], { fails: true }), 30);

// ── The NAS folders ─────────────────────────────────────────────
for (const folder of [`${PROJECT}/data`, DESIGNS, "/volume1/styleguides"]) mkdirSync(folder, { recursive: true });
const gateway = docker("network", "inspect", "bridge", "--format", "{{(index .IPAM.Config 0).Gateway}}");
writeFileSync(`${PROJECT}/.env`, [
  `POPDAM_SERVER_URL=http://${gateway}:${server.address().port}`, "AGENT_KEY=test", "SCAN_ROOTS=/mnt/nas/mac", "NAS_CONTAINER_MOUNT_ROOT=/mnt/nas/mac", "",
].join("\n"));

/** The Compose file as it was up to bridge 1.17.x: the bridge itself holds the socket. */
const OLD_COMPOSE = `services:
  bridge-agent:
    image: ${BRIDGE}
    container_name: popdam-bridge
    restart: unless-stopped
    env_file: .env
    environment:
      POPDAM_CONTAINER_NAME: popdam-bridge
      POPDAM_COMPOSE_PATH: /app/compose/docker-compose.yml
    volumes:
      - /volume1/mac:/mnt/nas/mac
      - /volume1/styleguides:/mnt/nas/styleguides:ro
      - ${PROJECT}/data:/data
      - ${PROJECT}:/app/compose:ro
      - /var/run/docker.sock:/var/run/docker.sock
`;
const NEW_COMPOSE = readFileSync(join(REPO, "deploy/synology/docker-compose.yml"), "utf8");

/** Exactly one bridge, made by the original project, up at the first try. */
function assertOneBridge() {
  const names = docker("ps", "-a", "--format", "{{.Names}}", "--filter", "name=popdam-bridge").split("\n").filter((name) => name !== "popdam-bridge-updater");
  assert.deepEqual(names, ["popdam-bridge"]);
  const { State, RestartCount, Config } = inspect("popdam-bridge");
  assert.equal(State.Running, true);
  assert.equal(RestartCount, 0);
  assert.equal(Config.Labels["com.docker.compose.project"], "popdam");
  assert.equal(Config.Labels["com.docker.compose.project.working_dir"], PROJECT);
}

/** What the bridge leaves behind when it makes, changes, copies and moves staff files: owner, group, rights, time. */
function fileTraces() {
  rmSync(`${DESIGNS}/staff`, { recursive: true, force: true });
  mkdirSync(`${DESIGNS}/staff`);
  for (const name of ["changed", "copied", "moved"]) {
    writeFileSync(`${DESIGNS}/staff/${name}`, "made up");
    chmodSync(`${DESIGNS}/staff/${name}`, 0o2640);
    chownSync(`${DESIGNS}/staff/${name}`, 1033, 100);
  }
  chmodSync(`${DESIGNS}/staff`, 0o750);
  chownSync(`${DESIGNS}/staff`, 1024, 100);
  docker("exec", "popdam-bridge", "sh", "-ec", `cd /mnt/nas/mac/staff
    touch -d 2026-01-02T03:04:05Z changed copied moved
    echo made > made; echo made > created; echo changed >> changed; cp -p copied copy; mv moved moved-here; chown 1033:100 created; chmod 2660 created`);
  return run("stat", ["-c", "%n %u:%g %a", "made", "created", "changed", "copied", "copy", "moved-here", "."], { cwd: `${DESIGNS}/staff` });
}

/** Presses "Update" with an image that cannot start, and returns how that leaves the machine. */
async function failedStart(name) {
  publish(name, { entrypoint: ["/does-not-exist"] });
  press("apply_update");
  await reported("updating");
  const state = await until("a bridge that did not start", () => {
    const all = JSON.parse(`[${docker("ps", "-a", "--format", "json", "--filter", "name=popdam-bridge").split("\n").join(",")}]`)
      .filter((container) => !container.Names.startsWith("popdam-bridge-updater"));
    return all.length === 1 && inspect(all[0].Names).Config.Entrypoint[0] === "/does-not-exist" && !inspect(all[0].Names).State.Running ? all[0] : null;
  });
  // The one-shot Compose container goes away by itself.
  await until("no leftover", () => !docker("ps", "-a", "--format", "{{.Names}}").match(/popdam-bridge-updater-\d/));
  return { name: state.Names, state: state.State };
}

try {
  step("old Compose file, published bridge, and an image that cannot start: how today's updater leaves it");
  writeFileSync(`${PROJECT}/docker-compose.yml`, OLD_COMPOSE);
  publish("published", { program: "published" });
  compose("up", "-d");
  await runs("published");
  assertOneBridge();
  const oldOutcome = await failedStart("broken-old");
  console.log(oldOutcome);

  step("old Compose file: today's bridge installs this checkout's bridge the old way");
  publish("published", { program: "published" });
  compose("up", "-d", "--pull", "always", "--force-recreate");
  await runs("published");
  publish("build-a");
  press("apply_update");
  await runs("build-a");
  assertOneBridge();
  const oldTraces = fileTraces();

  step("the one-time change to the new Compose file");
  writeFileSync(`${PROJECT}/docker-compose.yml`, NEW_COMPOSE);
  docker("tag", "e2e/build-a", BRIDGE);
  compose("up", "-d");
  await runs("build-a");
  assertOneBridge();
  assert.ok(!JSON.stringify(inspect("popdam-bridge").Mounts).includes("docker.sock"), "the bridge has no Docker socket");
  assert.ok(run("docker", ["exec", "popdam-bridge", "test", "-e", "/var/run/docker.sock"], { fails: true }));

  step("files made and moved by the bridge look the same as before");
  const newTraces = fileTraces();
  console.log(newTraces);
  assert.equal(newTraces, oldTraces);

  step("a check finds the next build");
  publish("build-b");
  press("check_update");
  const checked = await until("the result of the check", () => reports[0]);
  assert.equal(checked.update_available, true);
  assert.equal(checked.current_digest, inspect("popdam-bridge").Image);

  for (const build of ["build-b", "build-c"]) {
    step(`the updater installs ${build}`);
    if (build !== "build-b") publish(build);
    const updaterBefore = inspect("popdam-bridge-updater").Id;
    press("apply_update");
    await runs(build);
    assertOneBridge();
    assert.deepEqual(reports.map(({ status }) => status), ["updating"]);
    assert.equal(inspect("popdam-bridge-updater").Id, updaterBefore, "the updater itself is not replaced");
  }

  step("a check right after that finds nothing");
  press("check_update");
  assert.equal((await until("the result of the check", () => reports[0])).update_available, false);

  step("a failed pull leaves the old bridge running");
  const before = inspect("popdam-bridge").Id;
  docker("stop", "e2e-registry");
  press("apply_update");
  const failed = await reported("failed");
  assert.match(failed.error, /^docker pull failed: /);
  assert.equal(inspect("popdam-bridge").Id, before);
  assertOneBridge();
  docker("start", "e2e-registry");
  await sleep(2_000);

  step("an image that cannot start ends as it did with the old updater");
  assert.deepEqual(await failedStart("broken-new"), oldOutcome);
  const status = JSON.parse(docker("exec", "popdam-bridge-updater", "cat", "/status/status.json"));
  assert.equal(status.state, "failed");
  console.log(status.error);

  step("the documented way back: a good image and Compose");
  publish("build-d");
  compose("up", "-d", "--pull", "always", "--no-deps", "--force-recreate", "bridge-agent");
  await runs("build-d");
  assertOneBridge();

  console.log("\nAll update steps passed.");
} catch (e) {
  for (const name of ["popdam-bridge", "popdam-bridge-updater"]) {
    const log = spawnSync("docker", ["logs", "--tail", "40", name], { encoding: "utf8" });
    console.error(`\n--- ${name}\n${log.stdout}${log.stderr}`);
  }
  console.error("\nreports:", reports, "last check-in:", lastCheckIn);
  throw e;
} finally {
  server.closeAllConnections();
  server.close();
  if (existsSync(`${PROJECT}/docker-compose.yml`)) spawnSync("docker", ["compose", "-p", "popdam", "down", "-v"], { cwd: PROJECT });
}
