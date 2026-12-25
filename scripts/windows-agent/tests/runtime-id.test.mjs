import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { computeRuntimeId, readRepositoryRuntime } from "../runtime-id.mjs";

const workflow = readFileSync(new URL("../../../.github/workflows/publish-windows-agent.yml", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");

const base = () => ({
  nodeVersion: "20.19.0",
  lock: {
    packages: {
      "": { version: "1.0.0" },
      "node_modules/a": { version: "1.0.0", integrity: "x" },
      "node_modules/test-tool": { version: "1.0.0", integrity: "y", dev: true },
    },
  },
  sources: ["one\ntwo\n"],
});
const id = (change = () => {}) => {
  const input = base();
  change(input);
  return computeRuntimeId(input);
};

test("the id ignores the agent's version, development packages, key order and line endings", () => {
  assert.equal(id((i) => { i.lock.packages[""].version = "2.0.0"; }), id());
  assert.equal(id((i) => { i.lock.packages["node_modules/test-tool"].version = "9.0.0"; }), id());
  assert.equal(id((i) => { i.lock.packages = Object.fromEntries(Object.entries(i.lock.packages).reverse()); }), id());
  assert.equal(id((i) => { i.sources = ["one\r\ntwo\r\n"]; }), id());
});

test("the id changes with Node, any runtime package and the bundled shared code", () => {
  const changed = [
    id((i) => { i.nodeVersion = "24.1.0"; }),
    id((i) => { i.lock.packages["node_modules/a"].version = "1.0.1"; }),
    id((i) => { i.lock.packages["node_modules/a"].integrity = "z"; }),
    id((i) => { i.lock.packages["node_modules/b"] = { version: "1.0.0" }; }),
    id((i) => { i.sources = ["one\n"]; }),
  ];
  assert.equal(new Set([id(), ...changed]).size, changed.length + 1);
  assert.throws(() => id((i) => { i.nodeVersion = ""; }), /Invalid Node version/);
});

test("the repository id is computed from the version file", () => {
  assert.match(readRepositoryRuntime().runtime_id, /^[0-9a-f]{64}$/);
  assert.match(readRepositoryRuntime().node_version, /^\d+\.\d+\.\d+$/);
});

test("an in-place upgrade keeps pairing, .env, launcher and startup mode", () => {
  const install = workflow.slice(workflow.indexOf('Section "Install"'), workflow.indexOf('Section "Uninstall"'));
  const stop = install.indexOf('StrCmp $UpgradeOnly "1" install_done');
  const record = install.indexOf('File "runtime.json"');
  assert.ok(record > install.indexOf('File /r "node_modules'), "the record is written after the packages");
  assert.ok(stop > record);
  assert.ok(install.indexOf("-PreflightOnly") < install.indexOf('RMDir /r "$INSTDIR\\node_modules"'));
  for (const kept of ['File "popdam-launcher.bat"', 'FileOpen $0 "$INSTDIR\\.env"', 'agent-config.json" w', "schtasks /run"]) {
    assert.ok(install.indexOf(kept) > stop, kept);
  }
});
