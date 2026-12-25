/** Issue 2188: what the real Windows agent program does after an uncaught exception and after a rejected promise. */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const PRELOAD = `data:text/javascript,${encodeURIComponent(`
  process.on("message", (message) => {
    if (message === "throw") setTimeout(() => { throw new Error("test fault"); });
    if (message === "reject") Promise.reject(new Error("test rejection"));
  });
  process.channel?.unref();
`)}`;

test("a rejected promise is survived; an uncaught exception is logged and restarts the agent", { timeout: 60_000 }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "popdam-crash-"));
  const child = spawn(process.execPath, ["--import", "tsx", "--import", PRELOAD, join(__dirname, "index.ts")], {
    cwd: join(__dirname, ".."),
    // Only these settings: nothing saved on this computer may reach the test.
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: folder, TMP: folder, TMPDIR: folder,
      ProgramData: folder, POPDAM_DATA_FILE: join(folder, "agent-config.json"),
      // No server address: the agent stays in its start-up retry and touches nothing.
      POPDAM_SERVER_URL: "", SUPABASE_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  child.stderr!.on("data", (chunk) => { output += chunk; });
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  const closed = new Promise((resolve) => child.on("close", resolve));
  t.after(async () => { child.kill("SIGKILL"); await exited; rmSync(folder, { recursive: true, force: true }); });
  const logged = async (text: string) => {
    while (!output.includes(text)) {
      if (child.exitCode !== null || t.signal.aborted) assert.fail(`"${text}" was not logged (exit ${child.exitCode}):\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  await logged("main() failed");
  child.send("reject");
  await logged("test rejection");
  child.send("throw");
  assert.equal(await exited, 77);
  await closed;
  assert.equal(output.split("\n").filter((line) => line.includes('"error":"test fault"')).length, 1, "one handler, one log line");
});

/** Issue 2111: the several-databases mode is gone. The test above covers a normal start. */
test("an agent with TENANTS set says so and stops", { timeout: 60_000 }, (t) => {
  const folder = mkdtempSync(join(tmpdir(), "popdam-tenants-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const run = spawnSync(process.execPath, ["--import", "tsx", "--import", PRELOAD, join(__dirname, "index.ts")], {
    cwd: join(__dirname, ".."),
    encoding: "utf8",
    timeout: 50_000,
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: folder, TMP: folder, TMPDIR: folder,
      POPDAM_DATA_FILE: join(folder, "agent-config.json"), ProgramData: folder, POPDAM_SERVER_URL: "", SUPABASE_URL: "",
      TENANTS: '[{"name":"one","server_url":"http://127.0.0.1:1"}]',
    },
  });
  const output = run.stdout + run.stderr;
  assert.equal(run.status, 1, output);
  assert.match(output, /This agent no longer supports TENANTS/);
  assert.ok(!output.includes("main() failed"), "it does not start as something else");
});
