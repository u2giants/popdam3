import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { nasReadyForClaim, sgReadyForClaim } from "./claim-gate";
import { ClaimAccounting } from "./maintenance-lease";
import { createRenderPollDelay, renderPollDelay, RENDER_MAX_POLL_MS } from "./poll-delay";

test("render delay grows after five empty passes and spreads requests within the cap", () => {
  const noJitter = () => 0;
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map((count) =>
    renderPollDelay(count, 3_000, 15_000, noJitter)),
  [3_000, 3_000, 3_000, 3_000, 3_000, 6_000, 12_000, 15_000, 15_000]);
  assert.equal(renderPollDelay(5, 3_000, 15_000, () => 1), 6_600);
  assert.equal(renderPollDelay(6, 3_000, 15_000, () => 1), 13_200);
  assert.equal(renderPollDelay(7, 3_000, 15_000, () => 1), 13_500);
});

test("skips keep the busy delay without changing the empty streak, while a job clears it", () => {
  const delay = createRenderPollDelay(3_000);
  for (let i = 0; i < 4; i++) assert.equal(delay("empty"), 3_000);
  assert.equal(delay("skipped"), 3_000);
  assert.ok(delay("empty") >= 6_000);
  assert.equal(delay("work"), 3_000);
  assert.equal(delay("empty"), 3_000);
});

interface Job { job_id: string; relative_path?: string }

// Run the actual timer entry points without starting the agent or touching a share.
const source = ts.createSourceFile("index.ts", readFileSync(new URL("./index.ts", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest, true);

function runPoll(name: string, dependencies: Record<string, unknown>) {
  const entry = source.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name)!;
  let now = 0;
  let nextId = 0;
  const timers = new Map<number, { at: number; work: () => Promise<void> }>();
  const context = {
    performance: { now: () => now },
    stopAcceptingJobs: false,
    auxiliaryWork: 0,
    logger: { debug() {}, error() {}, info() {}, warn() {} },
    backgroundCallback: (_label: string, work: () => Promise<void>) => work,
    setTimeout: (work: () => Promise<void>, delay: number) => {
      timers.set(++nextId, { at: now + delay, work });
      return nextId;
    },
    clearTimeout: (id: number) => timers.delete(id),
    ...dependencies,
  };
  runInNewContext(ts.transpileModule(entry.getText(source) + `\n${name}();`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  const nextTimer = () => [...timers].sort(([, a], [, b]) => a.at - b.at)[0];
  return {
    context,
    time: () => now,
    spend: (ms: number) => { now += ms; },
    nextDelay: () => nextTimer()[1].at - now,
    async step() {
      const [id, { at, work }] = nextTimer();
      timers.delete(id);
      now = Math.max(now, at);
      await work();
    },
  };
}

function renderServer(latency = 0) {
  const claims: number[] = [];
  const shareChecks: number[] = [];
  const handled: string[] = [];
  let damJob: Job | null = null;
  let sgJob: Job | null = null;
  let failing = false;
  let response: Promise<void> | undefined;
  const poll = runPoll("startPolling", {
    config: { renderConcurrency: 2, pollIntervalMs: 3_000 },
    createRenderPollDelay,
    RENDER_MAX_POLL_MS, nasReadyForClaim, sgReadyForClaim,
    createNasMountGuard: () => async () => {
      shareChecks.push(poll.time());
      return { ok: true };
    },
    configReceived: true, agentId: "test", activeJobs: 0, claimAccounting: new ClaimAccounting(),
    heartbeatDelivery: { inFlight: 0 }, healthStatus: { healthy: true },
    isBackfillingPdfText: false, isBackfillingSgPdfText: false, isSamplingPdfText: false,
    isRunningCompatAudit: false, isRunningCompatAuditPreview: false,
    getUpdateState: () => ({ updating: false }), maintenancePausesClaims: () => false,
    cloudNasHost: "test", cloudNasMountPath: "", cloudNasShare: "", cloudNasUsername: "",
    cloudNasPassword: "", cloudSgNasMountPath: "", ensureSgNasMapped: async () => true,
    processJob: async (job: Job) => { handled.push(job.job_id); },
    processSgJob: async (job: Job) => { handled.push(job.job_id); },
    api: {
      async claimRender() {
        claims.push(poll.time());
        poll.spend(latency);
        if (response) await response;
        if (failing) throw new Error("stand-in server unavailable");
        const job = damJob;
        damJob = null;
        return job;
      },
      async claimSgRender() {
        claims.push(poll.time());
        poll.spend(latency);
        const job = sgJob;
        sgJob = null;
        return job;
      },
      async completeRender(id: string) { handled.push(id); },
    },
  });
  return {
    ...poll, claims, shareChecks, handled,
    fail: () => { failing = true; },
    holdClaim: (pending: Promise<void>) => { response = pending; },
    queue: (queue: "dam" | "sg", job: Job) => {
      if (queue === "dam") damJob = job;
      else sgJob = job;
    },
  };
}

test("ten idle minutes use fewer claims, keep checking the share, and pick up either queue within 15s", async () => {
  for (const queue of ["dam", "sg"] as const) {
    const server = renderServer();
    const idleEnd = 600_000;
    while (server.time() + server.nextDelay() <= idleEnd) await server.step();
    assert.ok(server.claims.length >= 80 && server.claims.length <= 100);
    assert.equal(server.shareChecks[0], 3_000);
    assert.ok(server.shareChecks.slice(1).every((at, i) =>
      at - server.shareChecks[i] <= RENDER_MAX_POLL_MS));
    server.queue(queue, { job_id: queue, relative_path: "fixture.png" });
    while (server.handled.length === 0 && server.time() + server.nextDelay() <= idleEnd + 15_000) {
      await server.step();
    }
    assert.deepEqual(server.handled, [queue]);
    assert.equal(server.nextDelay(), 3_000);
  }
});

test("the main share is checked on time while a render claim is still in flight", async () => {
  const server = renderServer();
  let release!: () => void;
  server.holdClaim(new Promise<void>((resolve) => { release = resolve; }));
  const claim = server.step();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(server.claims, [3_000]);
  await server.step();
  await server.step();
  assert.deepEqual(server.shareChecks, [3_000, 18_000, 33_000]);
  release();
  await claim;
});

test("failed requests back off and the stop flag prevents a claim after the idle wait", async () => {
  const server = renderServer();
  server.fail();
  while (server.claims.length < 8 && server.time() < 120_000) await server.step();
  assert.deepEqual(server.claims.slice(0, 5), [3_000, 6_000, 9_000, 12_000, 15_000]);
  assert.ok(server.claims[5] - server.claims[4] >= 6_000);
  assert.ok(server.claims[6] - server.claims[5] >= 12_000);
  assert.ok(server.claims[7] - server.claims[6] >= 13_500);
  server.context.stopAcceptingJobs = true;
  const stopDeadline = server.time() + 15_000;
  while (server.time() + server.nextDelay() <= stopDeadline) await server.step();
  assert.equal(server.claims.length, 8);
  assert.ok(server.nextDelay() <= 3_000);
});

test("a render with a missing path is reported and still resets the delay", async () => {
  const server = renderServer();
  while (server.claims.length < 14 && server.time() < 120_000) await server.step();
  server.queue("dam", { job_id: "missing-path" });
  while (server.handled.length === 0 && server.time() < 120_000) await server.step();
  assert.deepEqual(server.handled, ["missing-path"]);
  assert.equal(server.nextDelay(), 3_000);
});

test("TIFF date checks wait when empty or failing, drain work immediately, and honor stop", async () => {
  let claims = 0;
  let failing = false;
  let jobs: Array<{ id: string }> = [];
  const poll = runPoll("startTiffReinspectPolling", {
    tiffScanRunning: false, canStartAuxiliaryClaim: () => true,
    cloudNasMountPath: "", cloudNasHost: "", cloudNasShare: "", cloudNasUsername: "", cloudNasPassword: "",
    ensureNasMapped: async () => ({ ok: false, error: "test" }), agentId: "test",
    api: { async callApi(action: string) {
      if (action !== "claim-tiff-reinspect") return;
      claims++;
      if (failing) throw new Error("stand-in server unavailable");
      return { jobs };
    } },
  });
  await poll.step();
  assert.equal(poll.nextDelay(), 30_000);
  failing = true;
  await poll.step();
  assert.equal(poll.nextDelay(), 30_000);
  failing = false;
  jobs = [{ id: "date-check" }];
  await poll.step();
  assert.equal(poll.nextDelay(), 0);
  assert.equal(poll.context.auxiliaryWork, 0);
  poll.context.stopAcceptingJobs = true;
  await poll.step();
  assert.equal(claims, 3);
  assert.equal(poll.nextDelay(), 7_000);
});

test("two 500ms replies per pass leave time to claim a new PopSG job", async () => {
  const server = renderServer(500);
  while (server.claims.length < 16) await server.step();
  const lastRequest = server.claims.at(-1)!;
  server.queue("sg", { job_id: "queued", relative_path: "example.ai" });
  while (!server.handled.length && server.time() <= lastRequest + 15_000) await server.step();
  assert.deepEqual(server.handled, ["queued"]);
  assert.ok(server.claims[17] + 500 - lastRequest <= 15_000);
});
