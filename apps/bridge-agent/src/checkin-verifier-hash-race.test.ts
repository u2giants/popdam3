import assert from "node:assert/strict";
import { test } from "node:test";

process.env.POPDAM_SERVER_URL ??= "https://fixture.supabase.co";
const { resolveStuck } = await import("./checkin-verifier.js");

const baseItem = {
  checkout_id: "checkout-1",
  relative_path: "Decor/art.psd",
  expected_hash: "expected-hash",
  expected_size: 1024,
  original_hash: "original-hash",
  original_size: 512,
  resolve_due: true,
};

test("resolveStuck reports not_ready when the file changes while computing quick hash", async () => {
  const reports: unknown[] = [];
  const warnings: string[] = [];

  await resolveStuck(baseItem, "/mnt/Decor/art.psd", {
    stat: async () => ({ size: 1024 }),
    computeQuickHash: async () => {
      throw new Error("File changed while computing quick hash: /mnt/Decor/art.psd");
    },
    reportCheckinVerification: async (params) => {
      reports.push(params);
    },
    warn: (message) => warnings.push(message),
    info: () => {},
  });

  assert.deepEqual(reports, [
    {
      checkout_id: "checkout-1",
      outcome: "not_ready",
      detail: "Verification error: File changed while computing quick hash: /mnt/Decor/art.psd",
    },
  ]);
  assert.equal(warnings.length, 1);
});

test("resolveStuck still falls through to foreign on non-race read errors", async () => {
  const reports: unknown[] = [];

  await resolveStuck(baseItem, "/mnt/Decor/art.psd", {
    stat: async () => ({ size: 1024 }),
    computeQuickHash: async () => {
      throw new Error("EACCES: permission denied");
    },
    reportCheckinVerification: async (params) => {
      reports.push(params);
    },
    warn: () => {},
    info: () => {},
  });

  assert.deepEqual(reports, [
    {
      checkout_id: "checkout-1",
      outcome: "resolved",
      disk_state: "foreign",
    },
  ]);
});
