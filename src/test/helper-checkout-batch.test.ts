import { describe, expect, it, vi } from "vitest";
import { checkoutBatch, parseCheckoutBatch } from "../../apps/popdam-helper/src/shared/checkoutBatch";

describe("Helper batch checkout", () => {
  const a = "a".repeat(32), b = "b".repeat(32), c = "c".repeat(32);
  it("accepts bounded distinct tokens and rejects malformed, empty, duplicate and oversized input", () => {
    expect(parseCheckoutBatch(`${a},${b}`)).toEqual([a, b]);
    for (const input of ["", "bogus", `${a},${a}`, Array.from({ length: 51 }, (_, i) => i.toString(16).padStart(32, "0")).join(",")]) {
      expect(parseCheckoutBatch(input)).toBeNull();
    }
  });
  it("claims the whole batch before copying any files", async () => {
    const calls: string[] = [];
    await checkoutBatch([a, b, c], async (token) => {
      calls.push(`claim:${token}`);
      return token;
    }, async (claim) => {
      calls.push(`complete:${claim}`);
    });
    expect(calls).toEqual([`claim:${a}`, `claim:${b}`, `claim:${c}`, `complete:${a}`, `complete:${b}`, `complete:${c}`]);
  });

  it("continues later files after a failed claim or copy and reports both failures", async () => {
    const complete = vi.fn(async (claim: string) => {
      if (claim === a) throw new Error("Copy failed");
    });
    await expect(checkoutBatch([a, b, c], async (token) => {
      if (token === b) throw new Error("Locked");
      return token;
    }, complete)).rejects.toThrow("2 file(s) could not be checked out: Locked");
    expect(complete.mock.calls).toEqual([[a], [c]]);
  });
});
