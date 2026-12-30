import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { opEnv, opRead } from "./op-read.mjs";

test("the key file is loaded when the environment has no key", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "op-read-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "op-service-account"), "fixture-key\r\n");
  assert.equal(opEnv({ AI_DEVOPS_CONFIG_DIR: dir }).OP_SERVICE_ACCOUNT_TOKEN, "fixture-key");
});

test("a missing key stops clearly instead of using a personal sign-in", () => {
  assert.throws(() => opEnv({}, join(tmpdir(), "op-read-no-such-home")), /Missing 1Password service-account key/);
});

test("the read runs with the key and hides 1Password's own output on failure", () => {
  const env = { OP_SERVICE_ACCOUNT_TOKEN: "fixture-key" };
  const ok = opRead("op://v/i/f", { env, spawn: (_c, _a, o) => ({ status: o.env === env ? 0 : 1, stdout: "value\n" }) });
  assert.equal(ok, "value");
  assert.throws(() => opRead("op://v/i/f", { env, spawn: () => ({ status: 1, stderr: "detail" }) }), /`op read` failed/);
});
