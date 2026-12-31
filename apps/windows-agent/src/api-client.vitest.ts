// A server that accepts a call and never answers must not hold the agent (#2187).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "./api-client";
import { isCompatAlertThumbnail } from "./compat-audit";

const realTimeout = AbortSignal.timeout.bind(AbortSignal);
let limits: number[];

const silent = (_url: string, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
  });

let request: ReturnType<typeof vi.fn<typeof silent>>;

beforeEach(() => {
  limits = [];
  request = vi.fn(silent);
  vi.stubGlobal("fetch", request);
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return realTimeout(20);
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("a silent check-in fails at 30 seconds and the next one gets through", async () => {
  await expect(api.heartbeat("agent")).rejects.toThrow("agent-api heartbeat did not answer within 30 seconds");
  request.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })));
  await expect(api.heartbeat("agent")).resolves.toMatchObject({ ok: true });
  expect(limits).toEqual([30_000, 30_000]);
});

it("the Windows agent schedules another check-in after a scheduled check-in times out", async () => {
  vi.useFakeTimers();
  vi.stubEnv("TENANTS", "");
  const timeout = vi.mocked(AbortSignal.timeout);
  timeout.mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms).unref();
    return controller.signal;
  });

  const debug = vi.fn();
  const error = vi.fn();
  vi.doMock("./common/logger.js", () => ({
    getLogTail: () => [],
    logger: { info: vi.fn(), debug, warn: vi.fn(), error },
  }));
  vi.doMock("./config", () => ({
    startupSettingProblems: [],
    config: {
      supabaseUrl: "https://fixture.example",
      agentApiUrl: "https://fixture.example/agent-api",
      agentKey: "fixture-key",
      savedAgentId: "fixture-agent",
    },
  }));
  vi.doMock("./indra-provision", () => ({
    checkIndra: () => ({ state: "ready" }),
    beginProvisioningStatus: () => ({ state: "installing" }),
    provisionIndra: async () => ({ state: "ready" }),
  }));
  vi.doMock("./factory-approval-ocr", () => ({ runFactoryApprovalOcr: vi.fn() }));
  vi.doMock("./maintenance-lease", async (importOriginal) => ({
    ...await importOriginal<typeof import("./maintenance-lease")>(),
    currentCommandDeferral: () => undefined,
  }));
  vi.doMock("./updater", () => ({
    getUpdateState: () => ({}),
    // Startup has scheduled heartbeats by this point. Leave unrelated background jobs stopped.
    postRestartHealthCheck: () => new Promise(() => {}),
  }));

  const originalListeners = {
    uncaughtException: process.listeners("uncaughtException"),
    unhandledRejection: process.listeners("unhandledRejection"),
  };
  try {
    const success = () => new Response(JSON.stringify({ ok: true }));
    request.mockResolvedValueOnce(success()).mockImplementationOnce(silent).mockResolvedValueOnce(success());
    await import("./index");
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(error).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(error).toHaveBeenCalledWith("Heartbeat failed", expect.objectContaining({
      error: "agent-api heartbeat did not answer within 30 seconds",
      consecutiveFailures: 1,
    }));
    expect(request).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls.map(([, init]) => JSON.parse(init!.body as string).action)).toEqual([
      "heartbeat", "heartbeat", "heartbeat",
    ]);
    expect(debug).toHaveBeenCalledWith("Heartbeat sent");
    expect(error).toHaveBeenCalledTimes(1);
  } finally {
    for (const event of ["uncaughtException", "unhandledRejection"] as const) {
      for (const listener of (event === "uncaughtException" ? process.listeners("uncaughtException") : process.listeners("unhandledRejection"))) {
        if (!originalListeners[event].some(original => original === listener)) process.removeListener(event, listener);
      }
    }
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.doUnmock("./common/logger.js");
    vi.doUnmock("./config");
    vi.doUnmock("./indra-provision");
    vi.doUnmock("./factory-approval-ocr");
    vi.doUnmock("./maintenance-lease");
    vi.doUnmock("./updater");
  }
});

it("a claim whose answer is lost is not sent again", async () => {
  await expect(api.claimRender("agent")).rejects.toThrow("did not answer");
  expect(request).toHaveBeenCalledTimes(1);
});

it("paid page reading waits 60 seconds and is sent once", async () => {
  await expect(api.transcribePdfPage("asset", Buffer.from("x"), "model")).rejects.toThrow("within 60 seconds");
  expect(request).toHaveBeenCalledTimes(1);
  expect(limits).toEqual([60_000]);
});

it("pairing and the picture check stop too", async () => {
  await expect(api.pair("code-1234", "agent")).rejects.toThrow("Pairing network error");
  await expect(isCompatAlertThumbnail("https://fixture.example/a.jpg")).resolves.toBe(false);
  expect(limits).toEqual([30_000, 30_000]);
});
