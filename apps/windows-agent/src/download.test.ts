import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { downloadToFile } from "./download";

const LIMIT_MS = 300;

async function withServer(listener: RequestListener, run: (url: string, file: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(path.join(tmpdir(), "agent-download-"));
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, path.join(dir, "file.zip"));
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a slow download that keeps moving finishes, though it takes longer than the limit", async () => {
  await withServer((_req, res) => {
    let sent = 0;
    const timer = setInterval(() => {
      res.write("x".repeat(10));
      if (++sent === 10) {
        clearInterval(timer);
        res.end();
      }
    }, 60);
  }, async (url, file) => {
    const start = Date.now();
    await downloadToFile(url, file, () => {}, LIMIT_MS);
    assert.ok(Date.now() - start > LIMIT_MS);
    assert.equal(readFileSync(file, "utf8").length, 100);
  });
});

const quietServers: Array<[string, RequestListener]> = [
  ["never answers", () => {}],
  ["stops halfway", (_req, res) => {
    res.writeHead(200, { "Content-Length": "100" });
    res.write("half");
  }],
];
for (const [name, listener] of quietServers) {
  test(`a download that ${name} is stopped`, async () => {
    await withServer(listener, async (url, file) => {
      await assert.rejects(downloadToFile(url, file, () => {}, LIMIT_MS), /nothing arrived for 0\.3 seconds/);
    });
  });
}

test("an error answer and an untrusted final address are refused", async () => {
  await withServer((_req, res) => {
    res.statusCode = 404;
    res.end("no");
  }, async (url, file) => {
    await assert.rejects(downloadToFile(url, file, () => {}, LIMIT_MS), /Download failed: 404/);
  });
  await withServer((_req, res) => {
    res.end("data");
  }, async (url, file) => {
    await assert.rejects(downloadToFile(url, file, () => { throw new Error("untrusted"); }, LIMIT_MS), /untrusted/);
  });
});
