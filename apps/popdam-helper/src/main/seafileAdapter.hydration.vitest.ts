import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fake SeaDrive file. `size` is what SeaDrive reports; `blocks` is what the disk
// holds (Node stat().blocks, 512-byte units). `statHook` runs before each stat so a
// test can change the file as the adapter polls it.
interface FakeFile { size: number; blocks?: number }
let file: FakeFile | null = null;
let statHook: (() => void) | null = null;
let openHook: (() => void) | null = null;

const enoent = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });

const accessMock = vi.fn(async () => {
  if (!file) throw enoent();
});
const statMock = vi.fn(async () => {
  statHook?.();
  if (!file) throw enoent();
  return { size: file.size, blocks: file.blocks, isDirectory: () => false };
});
const openMock = vi.fn(async () => {
  openHook?.();
  if (!file) throw enoent();
  return {
    read: vi.fn(async () => ({ bytesRead: 1 })),
    close: vi.fn(async () => {}),
  };
});

vi.mock("fs/promises", () => ({
  access: (...args: unknown[]) => (accessMock as (...a: unknown[]) => unknown)(...args),
  open: (...args: unknown[]) => (openMock as (...a: unknown[]) => unknown)(...args),
  readdir: vi.fn(async () => []),
  stat: (...args: unknown[]) => (statMock as (...a: unknown[]) => unknown)(...args),
}));
vi.mock("./credentials", () => ({ loadToken: vi.fn(() => null) }));
vi.mock("./config", () => ({ saveConfig: vi.fn() }));
vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("./pathSafety", () => ({ joinWithinRoot: vi.fn((root: string, rel: string) => `${root}/${rel}`) }));

import { ensureHydrated } from "./seafileAdapter";

const PATH = "C:/seadrive/acct/lib/file.psd";
const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");

function setPlatform(value: string): void {
  Object.defineProperty(process, "platform", { value, configurable: true });
}

/** Start hydration and attach handlers at once so a rejection is never unhandled. */
function start(opts: { intervalMs?: number; maxAttempts?: number } = {}) {
  const result: { done: boolean; error?: Error } = { done: false };
  const promise = ensureHydrated(PATH, opts).then(
    () => { result.done = true; },
    (e: Error) => { result.done = true; result.error = e; },
  );
  return { result, promise };
}

/** Let the adapter's first readings run without advancing the clock. */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  file = null;
  statHook = null;
  openHook = null;
  accessMock.mockClear();
  statMock.mockClear();
  openMock.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  if (originalPlatform) Object.defineProperty(process, "platform", originalPlatform);
});

describe("ensureHydrated on Windows (disk blocks decide)", () => {
  beforeEach(() => setPlatform("win32"));

  it("a. resolves at once, without a timer or a nudge, when wholly on disk", async () => {
    file = { size: 5000, blocks: 10 }; // 10 * 512 = 5120 >= 5000
    const { result, promise } = start();
    await promise;
    expect(result).toEqual({ done: true });
    expect(openMock).not.toHaveBeenCalled();
  });

  it("b. partly on disk: pending after the first reading, ready once the disk catches up", async () => {
    file = { size: 10000, blocks: 8 }; // 4096 < 10000
    const { result } = start();
    await flush();
    expect(result.done).toBe(false);

    file.blocks = 20; // 10240 >= 10000
    await vi.advanceTimersByTimeAsync(3000);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("c. blocks 0 at first, complete after the nudge: resolves at once, opened once", async () => {
    file = { size: 5000, blocks: 0 };
    openHook = () => { if (file) file.blocks = 10; };
    const { result, promise } = start();
    await promise;
    expect(result.done).toBe(true);
    expect(openMock).toHaveBeenCalledTimes(1);
  });

  it("d. small compressed file whose blocks stay below size: ready at 6000 ms, not 5999", async () => {
    file = { size: 1000, blocks: 1 }; // 512 < 1000 forever
    const { result } = start();
    await vi.advanceTimersByTimeAsync(5999);
    expect(result.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("e. zero bytes: nudged again at every reading and never ready while empty", async () => {
    file = { size: 0, blocks: 0 };
    const { result } = start();
    await flush();
    const afterFirst = openMock.mock.calls.length; // initial nudge + first reading
    expect(afterFirst).toBe(2);

    for (let k = 1; k <= 3; k++) {
      await vi.advanceTimersByTimeAsync(3000);
      expect(openMock).toHaveBeenCalledTimes(afterFirst + k);
      expect(result.done).toBe(false);
    }

    file = { size: 100, blocks: 1 }; // content arrives and is wholly on disk
    await vi.advanceTimersByTimeAsync(3000);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("f. file disappears while waiting: the unavailable error", async () => {
    file = { size: 10000, blocks: 8 };
    const { result } = start();
    await flush();
    expect(result.done).toBe(false);

    file = null;
    await vi.advanceTimersByTimeAsync(3000);
    expect(result.done).toBe(true);
    expect(result.error?.message).toMatch(/became unavailable during hydration/);
  });

  it.each([undefined, NaN])("i. blocks %s: takes the 6000 ms path, not an immediate return", async (blocks) => {
    file = { size: 1000, blocks: blocks as number | undefined };
    const { result } = start();
    await vi.advanceTimersByTimeAsync(5999);
    expect(result.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("h. size changes at every reading: fails after 60 readings (180000 ms), not before", async () => {
    file = { size: 1, blocks: 0 };
    statHook = () => { if (file) file.size += 1; };
    const { result } = start();
    await vi.advanceTimersByTimeAsync(179999);
    expect(result.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(result.done).toBe(true);
    expect(result.error?.message).toMatch(/did not finish hydrating from SeaDrive in time/);
  });
});

describe("ensureHydrated on Mac (readings decide, disk blocks ignored)", () => {
  beforeEach(() => setPlatform("darwin"));

  it("g. complete with full blocks: pending at 5999 ms, ready at 6000 ms, opened once", async () => {
    file = { size: 1000, blocks: 8 }; // blocks would prove it on Windows only
    const { result } = start();
    await vi.advanceTimersByTimeAsync(5999);
    expect(result.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
    expect(openMock).toHaveBeenCalledTimes(1);
  });
});
