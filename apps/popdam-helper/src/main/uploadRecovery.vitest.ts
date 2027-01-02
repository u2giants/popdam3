// The upload queue against a stand-in file server that goes quiet (#2187), and
// check-ins that replace a file through it (#2528).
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
/** What the file server holds, by full path. */
const stored = new Map<string, string>();
const calls: string[] = [];
const uploads: string[] = [];
let quietUploads: number;
let cutUploads: number;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "upload-recovery-"));
  completed.length = 0;
  uploads.length = 0;
  calls.length = 0;
  quietUploads = 0;
  cutUploads = 0;
  stored.clear();
  server = createServer(async (req, res) => {
    // Like the real one: the old file stays until the whole upload has arrived.
    if (cutUploads-- > 0) return void req.once("data", () => req.destroy());
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = await new Response(Buffer.concat(chunks), { headers: { "Content-Type": req.headers["content-type"]! } }).formData();
    calls.push(`${form.get("api")} ${form.get("method")}`);
    const file = form.get("file") as File;
    uploads.push(file.name);
    if (form.get("overwrite") === "true") stored.set(`${form.get("path")}/${file.name}`, await file.text());
    if (quietUploads-- > 0) return; // The file is there, but the answer never comes.
    res.end('{"success":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

function job(id: string, changes: Record<string, unknown> = {}) {
  writeFileSync(join(dir, `${id}.snap`), id.repeat(1000));
  return {
    checkoutId: id, status: "pending", retryCount: 0, lastAttempt: null,
    snapshotPath: join(dir, `${id}.snap`), relativePath: `Root/folder/${id}.ai`, filename: `${id}.ai`,
    tempSuffix: ".tmp", uploadMethod: "synology_file_station", synologyShare: "share",
    synologyUrl: "http://127.0.0.1", synologyPort: String((server.address() as AddressInfo).port),
    ...changes,
  };
}

async function run(...jobs: unknown[]) {
  vi.resetModules();
  writeFileSync(join(dir, "upload-queue.json"), JSON.stringify(jobs));
  const queue = await import("./uploadQueue");
  queue.initQueue();
  await queue.processQueue();
  return queue;
}

const A = "/share/Root/folder/a.ai";

it("starts the next upload when one gets no answer, then retries it, and each file arrives once", async () => {
  quietUploads = 1;
  const queue = await run(job("a"), job("b"));

  expect(uploads).toEqual(["a.ai", "b.ai", "a.ai"]);
  expect(completed).toEqual(["b", "a"]);
  expect([...stored]).toEqual([[A, "a".repeat(1000)], ["/share/Root/folder/b.ai", "b".repeat(1000)]]);
  expect(queue.getPendingJobs()).toEqual([]);
});

it("replaces the existing file in one step when the direct write is unavailable", async () => {
  stored.set(A, "old");
  // No root mapping is set, so the direct write fails.
  await run(job("a", { uploadMethod: "smb_local" }));

  expect([...stored]).toEqual([[A, "a".repeat(1000)]]);
  expect(calls).toEqual(["SYNO.FileStation.Upload upload"]);
  expect(completed).toEqual(["a"]);
});

it("replaces a file that is directly in the shared folder", async () => {
  await run(job("a", { relativePath: "a.ai" }));
  expect([...stored.keys()]).toEqual(["/share/a.ai"]);
});

it("keeps the old file when an upload is cut off, and replaces it on the next try", async () => {
  stored.set(A, "old");
  cutUploads = 5;
  const queue = await run(job("a"));
  expect(stored.get(A)).toBe("old");
  expect(completed).toEqual([]);
  expect(queue.getPendingJobs()).toEqual([{ checkoutId: "a", status: "failed", retryCount: 5 }]);

  cutUploads = 0;
  await run(job("a"));
  expect([...stored]).toEqual([[A, "a".repeat(1000)]]);
  expect(completed).toEqual(["a"]);
});

it("does no harm when the file was replaced but the answer was lost", async () => {
  stored.set(A, "old");
  quietUploads = 1;
  await run(job("a"));
  expect(uploads).toEqual(["a.ai", "a.ai"]);
  expect([...stored]).toEqual([[A, "a".repeat(1000)]]);
  expect(completed).toEqual(["a"]);
});

it.each([{ synologyUrl: null }, { synologyShare: null }, { synologyShare: undefined }])(
  "sends nothing without an address or a shared folder: %o",
  async (missing) => {
    const queue = await run(job("a", missing));
    expect(uploads).toEqual([]);
    expect(completed).toEqual([]);
    expect(queue.getPendingJobs()[0].status).toBe("failed");
  },
);

it("retries only completion when the server unlocked the asset but its reply was lost", async () => {
  const { completeCheckin } = await import("./damClient");
  vi.mocked(completeCheckin).mockImplementationOnce(async () => {
    stored.set(A, "newer"); // A newer check-in landed before the retry.
    throw new Error("Timed out");
  });
  const queue = await run(job("a"));
  expect(uploads).toEqual(["a.ai"]);
  expect(stored.get(A)).toBe("newer");
  expect(completed).toEqual(["a"]);
  expect(queue.getPendingJobs()).toEqual([]);
});
