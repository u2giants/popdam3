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
