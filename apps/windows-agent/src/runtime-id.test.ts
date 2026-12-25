import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BASELINE_RUNTIME_ID, readInstalledRuntimeId, releaseNeedsInstaller } from "./runtime-id";

const INSTALLED = "a".repeat(64);
const OTHER = "b".repeat(64);

test("the installed record is used only when it is intact and matches the running Node", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "runtime-id-"));
  const file = path.join(dir, "runtime.json");
  const read = (content: string) => {
    writeFileSync(file, content);
    return readInstalledRuntimeId(file, "24.1.0");
  };
  try {
    assert.equal(readInstalledRuntimeId(file, "24.1.0"), "unknown");
    assert.equal(read(JSON.stringify({ runtime_id: INSTALLED, node_version: "24.1.0" })), INSTALLED);
    assert.equal(read(JSON.stringify({ runtime_id: INSTALLED, node_version: "20.19.0" })), "unknown");
    for (const damaged of ["", "{", "null", "{}", JSON.stringify({ runtime_id: 7, node_version: "24.1.0" })]) {
      assert.equal(read(damaged), "unknown", damaged);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a release needs the installer only when its runtime differs from the machine's", () => {
  assert.equal(releaseNeedsInstaller(INSTALLED, INSTALLED), false);
  assert.equal(releaseNeedsInstaller(OTHER, INSTALLED), true);
  for (const old of [undefined, null, "", "  ", 7, {}]) assert.equal(releaseNeedsInstaller(old, INSTALLED), false);
});

test("a machine with no installer record takes only releases that need the baseline runtime", () => {
  assert.equal(releaseNeedsInstaller(BASELINE_RUNTIME_ID, "unknown"), false);
  assert.equal(releaseNeedsInstaller(OTHER, "unknown"), true);
});
