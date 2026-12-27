// A server that accepts a call and never answers must not hold the bridge (#2187).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { pair } from "./api-client";
import { isCompatAlertThumbnail } from "./thumbnailer";

const realTimeout = AbortSignal.timeout.bind(AbortSignal);
let limits: number[];

beforeEach(() => {
  limits = [];
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    }));
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return realTimeout(20);
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("pairing fails after 30 seconds", async () => {
  await expect(pair("code", "agent")).rejects.toThrow(/timeout/i);
  expect(limits).toEqual([30_000]);
});

it("the picture check skips the picture after 30 seconds", async () => {
  await expect(isCompatAlertThumbnail("https://fixture.example/a.jpg", {} as never)).resolves.toBe(false);
  expect(limits).toEqual([30_000]);
});
