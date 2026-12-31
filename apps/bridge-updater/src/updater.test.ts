import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createUpdater, IMAGE } from "./updater.ts";

const HOST_DIR = "/nas/project";
const SELF = { Image: "sha256:updater", Mounts: [{ Source: HOST_DIR, Destination: "PROJECT" }], Config: { Labels: { "com.docker.compose.project": "popdam" } } };
const BRIDGE = { Id: "f00d", Config: { Labels: { "com.docker.compose.project": "popdam" } } };

/** An updater with a stand-in Docker. `fail` names the docker verb that goes wrong. */
function setUp(t: TestContext, options: { fail?: string; stderr?: string; compose?: boolean; bridge?: object } = {}) {
  const folder = mkdtempSync(join(tmpdir(), "bridge-updater-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const projectDir = join(folder, "project");
  mkdirSync(projectDir);
  if (options.compose !== false) writeFileSync(join(projectDir, "docker-compose.yml"), "services: {}\n");
  const requestFile = join(folder, "request.json");
  const statusFile = join(folder, "status.json");
  const calls: string[][] = [];
  let running = 0;
  let most = 0;
  const create = () => createUpdater({
    requestFile, statusFile, projectDir, bridge: "popdam-bridge", self: "self", log: () => {},
    docker: async (args) => {
      calls.push(args);
      if (args[0] === "pull") most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (args[0] === "run") running--;
      if (args[0] === options.fail) throw Object.assign(new Error(`Command failed: docker ${args.join(" ")}`), { stderr: options.stderr });
      if (args[0] !== "inspect") return "";
      if (args[1] === "self") return JSON.stringify({ ...SELF, Mounts: [{ Source: HOST_DIR, Destination: projectDir }] });
      if (args[3] === "{{json .}}") return JSON.stringify(options.bridge ?? BRIDGE);
      return args[1] === IMAGE ? "sha256:new\n" : "sha256:old\n";
    },
  });
  return {
    folder, requestFile, calls, create, updater: create(), mostAtOnce: () => most,
    status: () => { try { return JSON.parse(readFileSync(statusFile, "utf8")); } catch { return null; } },
    ask: (action: string, extra: object = {}) => {
      const id = randomUUID();
      writeFileSync(requestFile, JSON.stringify({ id, action, requested_at: new Date().toISOString(), ...extra }));
      return id;
    },
    verbs: () => calls.map(([verb]) => verb),
  };
}

test("updater recreates only the bridge, under the original project name and folder", async (t) => {
  const it = setUp(t);
  const id = it.ask("apply");
  await it.updater.poll();
  assert.deepEqual({ ...it.status(), updated_at: "" }, { id, state: "done", updated_at: "" });
  assert.deepEqual(it.calls.find(([verb]) => verb === "pull"), ["pull", IMAGE]);
  const run = it.calls.at(-1)!;
  assert.deepEqual([...run.slice(0, 6), ...run.slice(7, -1)], [
    "run", "--rm", "--sig-proxy=false", "--network", "none", "--name",
    "-v", "/var/run/docker.sock:/var/run/docker.sock", "-v", `${HOST_DIR}:${HOST_DIR}:ro`, "--entrypoint", "sh", "sha256:updater", "-c",
  ]);
  const script = run.at(-1)!.split("\n");
  assert.equal(script[1], `cd '${HOST_DIR}' || exit 1`);
  assert.equal(script[4], `if [ "$owner" = 'popdam' ]; then exec docker compose -p 'popdam' -f 'docker-compose.yml' up -d --force-recreate --no-deps bridge-agent; fi`);
});

test("updater reports both builds after a check and replaces nothing", async (t) => {
  const it = setUp(t);
  const id = it.ask("check");
  await it.updater.poll();
  assert.deepEqual({ ...it.status(), updated_at: "" }, { id, state: "done", current_digest: "sha256:old", latest_digest: "sha256:new", updated_at: "" });
  assert.deepEqual(it.verbs(), ["version", "pull", "inspect", "inspect"]);
});

test("updater ignores an image name in the request", async (t) => {
  const it = setUp(t);
  it.ask("apply", { image: "example.test/other:latest", service: "other", container: "other", args: ["--privileged"] });
  await it.updater.poll();
  assert.equal(it.status().state, "done");
  const everything = JSON.stringify(it.calls);
  assert.ok(!everything.includes("other") && !everything.includes("--privileged"));
});

for (const [name, text] of [
  ["half-written", '{"id":"'],
  ["empty", ""],
  ["with an unknown action", JSON.stringify({ id: randomUUID(), action: "run", requested_at: new Date().toISOString() })],
  ["with a command for an id", JSON.stringify({ id: "$(id)", action: "apply", requested_at: new Date().toISOString() })],
  ["not an object", "null"],
  ["far too long", JSON.stringify({ id: randomUUID(), action: "apply", requested_at: new Date().toISOString(), more: "x".repeat(5_000) })],
]) {
  test(`updater rejects a malformed request: ${name}`, async (t) => {
    const it = setUp(t);
    writeFileSync(it.requestFile, text);
    await it.updater.poll();
    assert.deepEqual({ ...it.status(), updated_at: "" }, { id: null, state: "failed", error: "The updater could not read the update request", updated_at: "" });
    assert.deepEqual(it.calls, []);
    it.ask("check");
    await it.updater.poll();
    assert.equal(it.status().state, "done", "the next good request still works");
  });
}

test("updater does not follow a link in the request folder", { skip: process.platform === "win32" }, async (t) => {
  const it = setUp(t);
  const target = join(it.folder, "target.json");
  writeFileSync(target, JSON.stringify({ id: randomUUID(), action: "apply", requested_at: new Date().toISOString() }));
  symlinkSync(target, it.requestFile);
  await it.updater.poll();
  assert.equal(it.status().state, "failed");
  assert.deepEqual(it.calls, []);
});

test("updater runs one update at a time", async (t) => {
  const it = setUp(t);
  it.ask("apply");
  const first = it.updater.poll();
  for (let i = 0; i < 20; i++) it.ask("apply");
  await first;
  await new Promise((resolve) => setTimeout(resolve, 5));
  await it.updater.poll();
  assert.equal(it.mostAtOnce(), 1);
  assert.equal(it.verbs().filter((verb) => verb === "run").length, 1, "requests made during an update are dropped");
  it.ask("apply");
  await it.updater.poll();
  assert.equal(it.verbs().filter((verb) => verb === "run").length, 2, "a later request is carried out");
});

test("updater carries a request out once, also after its own restart", async (t) => {
  const it = setUp(t);
  it.ask("apply");
  await it.updater.poll();
  await it.updater.poll();
  const restarted = it.create();
  restarted.start();
  await restarted.poll();
  assert.equal(it.verbs().filter((verb) => verb === "run").length, 1);
});

test("updater drops a request that is over a minute old", async (t) => {
  const it = setUp(t);
  it.ask("apply", { requested_at: new Date(Date.now() - 61_000).toISOString() });
  await it.updater.poll();
  assert.deepEqual(it.calls, []);
});

test("updater keeps the old bridge when the pull fails", async (t) => {
  const it = setUp(t, { fail: "pull", stderr: "no route to registry\n" });
  const id = it.ask("apply");
  await it.updater.poll();
  assert.deepEqual({ ...it.status(), updated_at: "" }, { id, state: "failed", error: "docker pull failed: no route to registry", updated_at: "" });
  assert.deepEqual(it.verbs(), ["version", "pull"]);
});

test("updater handles a failed start as before, and says what failed", async (t) => {
  const it = setUp(t, { fail: "run", stderr: "container popdam-bridge exited\n" });
  it.ask("apply");
  await it.updater.poll();
  assert.equal(it.status().error, "docker compose recreation failed; current container was left recoverable: container popdam-bridge exited");
});

test("updater stops without a Compose file", async (t) => {
  const it = setUp(t, { compose: false });
  it.ask("apply");
  await it.updater.poll();
  assert.equal(it.status().error, "No Compose file found; self-update stopped without replacing the running container");
  assert.ok(!it.verbs().includes("run"));
});

test("updater reports an unreachable Docker before it starts", async (t) => {
  const it = setUp(t, { fail: "version", stderr: "permission denied" });
  it.ask("apply");
  await it.updater.poll();
  assert.equal(it.status().error, "Docker socket not accessible — ensure /var/run/docker.sock is mounted in docker-compose.yml. Error: permission denied");
});

test("a restart during an update is reported as a failure", async (t) => {
  const it = setUp(t);
  writeFileSync(join(it.folder, "status.json"), JSON.stringify({ id: "x", state: "working" }));
  it.updater.start();
  assert.equal(it.status().error, "The updater restarted before the update finished");
});
