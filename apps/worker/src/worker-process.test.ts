/** Issue 2188: runs the real worker program against a stand-in database and stops it. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

/** Loaded before the worker: no request leaves this computer, and the test can trigger events inside it. */
const PRELOAD = `data:text/javascript,${encodeURIComponent(`
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => new URL(input?.url ?? input).hostname === "127.0.0.1"
    ? realFetch(input, init) : Promise.reject(new Error("blocked by the test"));
  process.on("message", (message) => {
    if (message === "stop") process.emit("SIGTERM", "SIGTERM");
  });
  process.channel?.unref();
`)}`;

type Beat = { status: string; instance?: string; updated_at: string };

async function startWorker(t: TestContext, initial: Beat | null = null) {
  const state = { beat: initial, beats: [] as string[] };
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const heartbeat = url.pathname.endsWith("/admin_config");
      if (heartbeat && request.method === "POST") {
        const row = [JSON.parse(body)].flat()[0];
        if (row.key === "WORKER_HEARTBEAT") { state.beat = row.value; state.beats.push(row.value.status); }
      }
      const asked = heartbeat && request.method === "GET" && url.searchParams.get("key") === "eq.WORKER_HEARTBEAT";
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(asked && state.beat ? [{ value: state.beat }] : []));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(process.execPath, ["--import", "tsx", "--import", PRELOAD, "src/index.ts"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, SUPABASE_SERVICE_ROLE_KEY: "test", LOG_LEVEL: "info" },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout!.on("data", (chunk) => { output += chunk; });
  child.stderr!.on("data", (chunk) => { output += chunk; });
  const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
  t.after(() => { child.kill("SIGKILL"); server.closeAllConnections(); server.close(); });
  const until = async (condition: () => boolean, what: string) => {
    const deadline = Date.now() + 30_000;
    while (!condition()) {
      if (Date.now() > deadline || child.exitCode !== null) assert.fail(`${what} did not happen (exit ${child.exitCode}):\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  return { child, exited, state, output: () => output, logged: (text: string) => until(() => output.includes(text), `log "${text}"`), until };
}

test("a stopped worker says it has left and exits cleanly, even when asked twice", async (t) => {
  const worker = await startWorker(t);
  await worker.logged("polling loop started");
  await worker.until(() => worker.state.beats.includes("running"), "first heartbeat");
  worker.child.send("stop");
  worker.child.send("stop");
  assert.equal(await worker.exited, 0);
  assert.equal(worker.state.beats.at(-1), "stopped");
  assert.match(worker.output(), /shutdown complete/);
});

test("a new worker takes no job and writes no heartbeat until the previous one has left", async (t) => {
  const previous = { status: "running", instance: "previous", updated_at: new Date().toISOString() };
  const worker = await startWorker(t, previous);
  await worker.logged("waiting for the previous worker");
  assert.deepEqual(worker.state.beats, []);
  assert.doesNotMatch(worker.output(), /polling loop started/);
  worker.state.beat = { ...previous, status: "stopped" };
  await worker.logged("previous worker has left");
  await worker.until(() => worker.state.beats.includes("running"), "first heartbeat");
});

test("a new worker stopped while it waits leaves the previous worker's record alone", async (t) => {
  const worker = await startWorker(t, { status: "running", instance: "previous", updated_at: new Date().toISOString() });
  await worker.logged("waiting for the previous worker");
  worker.child.send("stop");
  assert.equal(await worker.exited, 0);
  assert.deepEqual(worker.state.beats, []);
});
