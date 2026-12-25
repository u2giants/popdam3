// The upload queue against a stand-in file server that goes quiet (#2187).
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

let dir = "";
const completed: string[] = [];
vi.mock("electron", () => ({ app: { getPath: () => dir } }));
vi.mock("./logger", () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock("./credentials", () => ({ loadToken: () => "fixture", storeToken: vi.fn(), deleteToken: vi.fn() }));
vi.mock("./config", () => ({ getConfig: () => ({ rootMappings: [] }) }));
vi.mock("./damClient", () => ({
  completeCheckin: vi.fn(async (p: { checkout_id: string }) => {
    completed.push(p.checkout_id);
    return { ok: true, status: "complete" };
  }),
  redriveComplete: vi.fn(),
}));
vi.mock("@shared/constants", async (original) => ({
  ...(await original<typeof import("@shared/constants")>()),
  UPLOAD_RETRY_DELAY_MS: 1,
}));
vi.mock("./http", async (original) => {
  const http = await original<typeof import("./http")>();
  return { ...http, uploadForm: (u: Parameters<typeof http.uploadForm>[0]) => http.uploadForm(u, { silenceMs: 200, confirmMs: 200 }) };
});

let server: Server;
const stored = new Map<string, number>();
const uploads: string[] = [];
let quietUploads: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "upload-recovery-"));
  completed.length = 0;
  uploads.length = 0;
  stored.clear();
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": req.headers["content-type"]! } }).formData();
    if (form.get("method") === "upload") {
      const file = form.get("file") as File;
      uploads.push(file.name);
      stored.set(file.name, file.size);
      if (quietUploads-- > 0) return; // The file is there, but the answer never comes.
    } else {
      const from = (JSON.parse(form.get("path") as string)[0] as string).split("/").pop()!;
      stored.set(JSON.parse(form.get("name") as string)[0], stored.get(from)!);
      stored.delete(from);
    }
    res.end('{"success":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

it("starts the next upload when one gets no answer, then retries it, and each file arrives once", async () => {
  quietUploads = 1;
  const job = (id: string) => {
    writeFileSync(join(dir, `${id}.snap`), id.repeat(1000));
    return {
      checkoutId: id, status: "pending", retryCount: 0, lastAttempt: null,
      snapshotPath: join(dir, `${id}.snap`), relativePath: `Share/folder/${id}.ai`, filename: `${id}.ai`,
      tempSuffix: ".tmp", uploadMethod: "synology_file_station",
      synologyUrl: "http://127.0.0.1", synologyPort: String((server.address() as AddressInfo).port),
    };
  };
  writeFileSync(join(dir, "upload-queue.json"), JSON.stringify([job("a"), job("b")]));
  const queue = await import("./uploadQueue");
  queue.initQueue();
  await queue.processQueue();

  expect(uploads).toEqual(["a.ai.tmp", "b.ai.tmp", "a.ai.tmp"]);
  expect(completed).toEqual(["b", "a"]);
  expect([...stored]).toEqual([["b.ai", 1000], ["a.ai", 1000]]);
  expect(queue.getPendingJobs()).toEqual([]);
});

it("retries only completion when the server unlocked the asset but its reply was lost", async () => {
  quietUploads = 0;
  const { completeCheckin } = await import("./damClient");
  vi.mocked(completeCheckin).mockImplementationOnce(async () => {
    stored.set("a.ai", 999); // A newer check-in landed before the retry.
    throw new Error("Timed out");
  });
  const snapshotPath = join(dir, "a.snap");
  writeFileSync(snapshotPath, "old");
  writeFileSync(join(dir, "upload-queue.json"), JSON.stringify([{
    checkoutId: "a", status: "pending", retryCount: 0, snapshotPath,
    relativePath: "Share/folder/a.ai", filename: "a.ai", tempSuffix: ".tmp",
    uploadMethod: "synology_file_station", synologyUrl: "http://127.0.0.1",
    synologyPort: String((server.address() as AddressInfo).port),
  }]));
  const queue = await import("./uploadQueue");
  queue.initQueue();
  await queue.processQueue();
  expect(uploads).toEqual(["a.ai.tmp"]);
  expect(stored.get("a.ai")).toBe(999);
  expect(completed).toEqual(["a"]);
  expect(queue.getPendingJobs()).toEqual([]);
});
