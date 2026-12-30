/** Issue 2188: what the real bridge agent program does after an uncaught exception and after a rejected promise. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

/** The test jobs do not build this shared package, so the agent runs from its source. */
const PATH_FILTERS = new URL("../../../packages/path-filters/index.ts", import.meta.url).href;
const PRELOAD = `data:text/javascript,${encodeURIComponent(`
  import { registerHooks } from "node:module";
  registerHooks({ resolve: (name, context, next) => {
    const found = next(name === "@popdam/path-filters" ? "${PATH_FILTERS}" : name, context);
    return found.url.startsWith("${new URL(".", PATH_FILTERS).href}") ? { ...found, format: "module-typescript" } : found;
  } });
  process.on("message", (message) => {
    if (message === "throw") setTimeout(() => { throw new Error("test fault"); });
    if (message === "reject") Promise.reject(new Error("test rejection"));
  });
  process.channel?.unref();
`)}`;

test("a rejected promise is survived; an uncaught exception is logged and restarts the agent", { timeout: 60_000 }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "popdam-crash-"));
  // Accepts every request and never answers, so the agent stays in its start-up.
  const server = createServer((socket) => { socket.on("error", () => {}); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, ["--import", "tsx", "--import", PRELOAD, join(import.meta.dirname, "index.ts")], {
    cwd: join(import.meta.dirname, ".."),
    // Only these settings: nothing saved on this computer may reach the test.
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: folder, TMP: folder, TMPDIR: folder,
      POPDAM_SERVER_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, AGENT_KEY: "test",
      POPDAM_DATA_FILE: join(folder, "agent-config.json"), SCAN_ROOTS: folder, NAS_CONTAINER_MOUNT_ROOT: folder,
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  child.stderr!.on("data", (chunk) => { output += chunk; });
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  const closed = new Promise((resolve) => child.on("close", resolve));
  t.after(async () => { child.kill("SIGKILL"); await exited; server.close(); rmSync(folder, { recursive: true, force: true }); });
  const logged = async (text: string) => {
    while (!output.includes(text)) {
      if (child.exitCode !== null || t.signal.aborted) assert.fail(`"${text}" was not logged (exit ${child.exitCode}):\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  await logged("Bridge Agent starting");
  child.send("reject");
  await logged("test rejection");
  child.send("throw");
  assert.equal(await exited, 1);
  await closed;
  assert.equal(output.split("\n").filter((line) => line.includes('"error":"test fault"')).length, 1, "one handler, one log line");
});

/** Issue 2111: the several-databases mode is gone. The test above covers a normal start. */
test("an agent with TENANTS set says so and stops", { timeout: 60_000 }, (t) => {
  const folder = mkdtempSync(join(tmpdir(), "popdam-tenants-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = spawnSync(process.execPath, ["--import", "tsx", "--import", PRELOAD, join(import.meta.dirname, "index.ts")], {
    cwd: join(import.meta.dirname, ".."),
    encoding: "utf8",
    timeout: 50_000,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: folder, TMP: folder, TMPDIR: folder,
      POPDAM_DATA_FILE: join(folder, "agent-config.json"), POPDAM_SERVER_URL: "http://127.0.0.1:1", AGENT_KEY: "test", SCAN_ROOTS: folder, NAS_CONTAINER_MOUNT_ROOT: folder,
      TENANTS: '[{"name":"one","server_url":"http://127.0.0.1:1"}]',
    },
  });
  const output = run.stdout + run.stderr;
  assert.equal(run.status, 1, output);
  assert.match(output, /This agent no longer supports TENANTS/);
  assert.ok(!output.includes("Bridge Agent starting"), "it does not start as something else");
});
