/** Reading the dates of a TIFF. */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Mock filesystem + child_process before imports ──────────────

const mockStat = vi.fn();
const mockExecFile = vi.fn();

vi.mock("node:fs/promises", () => ({
  stat: (...args: unknown[]) => mockStat(...args),
}));

vi.mock("node:child_process", () => ({
  execFile: (...args: unknown[]) => mockExecFile(...args),
}));

vi.mock("node:util", () => ({
  promisify: (fn: (...args: unknown[]) => unknown) => (...args: unknown[]) => {
    return new Promise((resolve, reject) => {
      fn(...args, (err: Error | null, ...results: unknown[]) => {
        if (err) reject(err);
        else resolve(results.length === 1 ? results[0] : { stdout: results[0], stderr: results[1] });
      });
    });
  },
}));

// Mock logger
vi.mock("./common/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

// ── Import after mocks ──────────────────────────────────────────

import { captureTimestamps } from "./tiff-timestamps";

// ── Helpers ─────────────────────────────────────────────────────

const MOCK_DATE = new Date("2024-06-15T12:00:00Z");
const MOCK_DATE_2 = new Date("2024-06-15T12:00:01Z"); // 1s later

function mockStatResult(mtime: Date, birthtime?: Date) {
  return {
    atime: mtime,
    mtime,
    birthtime: birthtime ?? mtime,
    size: 1024,
    isFile: () => true,
    isDirectory: () => false,
  };
}

// ── Tests ───────────────────────────────────────────────────────

describe("TIFF timestamps", () => {
  const originalPlatform = process.platform;

  beforeEach(() => {
    vi.clearAllMocks();
    // Default: stat returns consistent timestamps
    mockStat.mockResolvedValue(mockStatResult(MOCK_DATE));
  });

  afterEach(() => {
    Object.defineProperty(process, "platform", { value: originalPlatform });
  });

  describe("captureTimestamps", () => {
    it("captures mtime and atime from stat", async () => {
      Object.defineProperty(process, "platform", { value: "linux" });
      mockStat.mockResolvedValueOnce(mockStatResult(MOCK_DATE, MOCK_DATE_2));

      const result = await captureTimestamps("/test/file.tif", "job-1");

      expect(result.mtime).toEqual(MOCK_DATE);
      expect(result.atime).toEqual(MOCK_DATE);
      expect(result.creationTime).toEqual(MOCK_DATE_2);
      expect(result.creationTimeSource).toBe("stat");
    });

    it("uses PowerShell for CreationTime on Windows", async () => {
      Object.defineProperty(process, "platform", { value: "win32" });
      mockStat.mockResolvedValueOnce(mockStatResult(MOCK_DATE));
      mockExecFile.mockImplementationOnce((_cmd: string, _args: string[], _opts: unknown, cb: (err: Error | null, ...results: unknown[]) => void) => {
        cb(null, "2024-06-15T10:00:00.0000000Z", "");
      });

      const result = await captureTimestamps("C:\\test\\file.tif", "job-1");

      expect(result.creationTime).toEqual(new Date("2024-06-15T10:00:00Z"));
      expect(result.creationTimeSource).toBe("powershell");
    });

    it("falls back to stat birthtime if PowerShell fails", async () => {
      Object.defineProperty(process, "platform", { value: "win32" });
      const btime = new Date("2024-01-01T00:00:00Z");
      mockStat.mockResolvedValueOnce(mockStatResult(MOCK_DATE, btime));
      mockExecFile.mockImplementationOnce((_cmd: string, _args: string[], _opts: unknown, cb: (err: Error | null, ...results: unknown[]) => void) => {
        cb(new Error("PowerShell not available"), "", "");
      });

      const result = await captureTimestamps("C:\\test\\file.tif");

      expect(result.creationTime).toEqual(btime);
      expect(result.creationTimeSource).toBe("stat");
    });
  });
});
