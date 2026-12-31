// #2543: after compressing, the file is opened once over the network. A made-up program stands in for smbclient.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { openOverNetwork } from "./sync-notice.js";

const login = { share: "//server/share", user: "SERVER/someone", password: "made-up-secret" };
const skip = process.platform === "win32" ? "needs a Unix shell; the agent runs on Linux" : false;

async function withProgram(answer: string, run: (program: string, seen: () => Promise<string>) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), "notice2543-"));
  try {
    const program = path.join(dir, "smbclient"), seen = path.join(dir, "seen");
    await writeFile(program, `#!/bin/sh\n{ echo "$@"; echo "$PASSWD"; cat; } > "${seen}"\n${answer}\n`);
    await chmod(program, 0o755);
    await run(program, () => readFile(seen, "utf8"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("opens the file by its name on the share, and keeps the password out of the arguments", { skip }, () =>
  withProgram(`echo 'open file \\art\\a; b.tif: for read/write fnum 7'`, async (program, seen) => {
    await openOverNetwork(login, "art/été/a; b.tif", program);
    assert.equal(await seen(), `//server/share -U SERVER/someone -m SMB3\nmade-up-secret\nopen "art\\été\\a; b.tif"\n`);
  }));

test("says why when the file server refuses", { skip }, () =>
  withProgram("echo 'session setup failed: NT_STATUS_LOGON_FAILURE'; exit 1", async (program) => {
    await assert.rejects(openOverNetwork(login, "art/a.tif", program), /^Error: NT_STATUS_LOGON_FAILURE$/);
  }));

test("a missing program is an error, not a crash", async () => {
  await assert.rejects(openOverNetwork(login, "art/a.tif", "/no/such/program"));
});

test("a name that could end the command early is refused", async () => {
  for (const name of ['art/a".tif', "art/a\nrm b.tif", "art/a\\b.tif"]) {
    await assert.rejects(openOverNetwork(login, name, "/no/such/program"), /cannot be used/);
  }
});
