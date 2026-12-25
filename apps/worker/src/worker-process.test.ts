/** Issue 2188: runs the real worker program against a stand-in database, then stops or breaks it. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import type { OpState } from "./types.js";

/** Loaded before the worker: no request leaves this computer, and the test can trigger events inside it. */
const PRELOAD = `data:text/javascript,${encodeURIComponent(`
  const realFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => new URL(input?.url ?? input).hostname === "127.0.0.1"
    ? realFetch(input, init) : Promise.reject(new Error("blocked by the test"));
  process.on("message", (message) => {
    if (message === "stop") process.emit("SIGTERM", "SIGTERM");
    if (message === "throw") setTimeout(() => { throw new Error("test fault"); });
    if (message.recording) import(message.module).then((submission) => {
      submission.saveAcceptedAcknowledgement(message.recording, () => new Promise(() => {}), async () => null);
      setTimeout(() => { throw new Error("test fault"); });
    });
    if (message === "reject") Promise.reject(new Error("test rejection"));
  });
  process.channel?.unref();
`)}`;

type Beat = { status: string; instance?: string; updated_at: string };

async function startWorker(t: TestContext, initial: Beat | null = null) {
  const state = { beat: initial, beats: [] as string[], saves: [] as Array<{ p_op_key: string; p_op_state: OpState; p_expected_revision: number }> };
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
      if (url.pathname.endsWith("/rpc/update_bulk_operation")) {
        const save = JSON.parse(body);
        state.saves.push(save);
        const operation = { ...save.p_op_state, state_revision: save.p_expected_revision + 1 };
        response.end(JSON.stringify({ ok: true, reason: "saved", operation, state_revision: operation.state_revision, lease_receipt_issued: false, provider_batch_id: operation.external_job.provider_batch_id }));
        return;
      }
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

test("an uncaught exception is logged and the worker exits for a restart", async (t) => {
  const worker = await startWorker(t);
  await worker.until(() => worker.state.beats.includes("running"), "first heartbeat");
  worker.child.send("throw");
  assert.equal(await worker.exited, 1);
  assert.match(worker.output(), /uncaught exception; restarting","error":"test fault"/);
  assert.equal(worker.state.beats.at(-1), "stopped", "the restarted worker need not wait");
});

test("a crash while waiting leaves the previous worker's record alone", async (t) => {
  const worker = await startWorker(t, { status: "running", instance: "previous", updated_at: new Date().toISOString() });
  await worker.logged("waiting for the previous worker");
  worker.child.send("throw");
  assert.equal(await worker.exited, 1);
  assert.deepEqual(worker.state.beats, []);
});

test("a rejected promise is logged and the worker keeps running", async (t) => {
  const worker = await startWorker(t);
  await worker.logged("polling loop started");
  worker.child.send("reject");
  await worker.logged("test rejection");
  worker.child.send("stop");
  assert.equal(await worker.exited, 0, "it was still running and stopped normally");
});

test("a crash while an accepted paid batch is being recorded still records it, once", async (t) => {
  const worker = await startWorker(t);
  await worker.logged("polling loop started");
  const leaseToken = "test-receipt";
  const job = {
    provider: "meta-responses", phase: "submitting", model: "model", submission_owner: "owner",
    lease_proof: createHash("md5").update(leaseToken).digest("hex"),
    lease_claimed_at: new Date().toISOString(), lease_expires_at: new Date(Date.now() + 60_000).toISOString(),
    items: [{ custom_id: "one", asset_id: "one", status: "prepared" }],
  };
  const claimed = { status: "running", run_id: "run", cursor: 4, started_at: "start", state_revision: 10, params: {}, progress: {}, external_job: job };
  const submitted = { ...claimed, external_job: { ...job, phase: "pending", provider_batch_id: "accepted-id" } };
  worker.child.send({
    module: new URL("./operation-submission.ts", import.meta.url).href,
    recording: { opKey: "paid-job", owner: "owner", leaseToken, claimed, submitted, attempts: 0 },
  });
  assert.equal(await worker.exited, 1);
  assert.deepEqual(worker.state.saves.map((save) => [save.p_op_key, save.p_op_state.external_job?.provider_batch_id]), [["paid-job", "accepted-id"]]);
  assert.match(worker.output(), /held provider acknowledgement at exit","opKey":"paid-job","saved":true/);
});
