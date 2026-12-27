import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type RequestListener, type Server } from "http";
import type { AddressInfo } from "net";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { fetchWithLimit, NO_ANSWER_MESSAGE, uploadForm } from "./http";

let server: Server;
let dir: string;

async function serve(listener: RequestListener): Promise<string> {
  server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "helper-http-"));
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  rmSync(dir, { recursive: true, force: true });
});

describe("fetchWithLimit", () => {
  it("returns the answer, including an error status", async () => {
    const url = await serve((_req, res) => res.writeHead(401, { "X-Test": "yes" }).end('{"a":1}'));
    const res = await fetchWithLimit(url);
    expect([res.status, res.headers.get("x-test"), await res.json()]).toEqual([401, "yes", { a: 1 }]);
  });

  it.each<[string, RequestListener]>([
    ["never answers", () => {}],
    ["stops after the headers", (_req, res) => { res.writeHead(200); res.write("{"); }],
  ])("says so in plain words when the server %s", async (_name, listener) => {
    await expect(fetchWithLimit(await serve(listener), {}, 100)).rejects.toThrow(NO_ANSWER_MESSAGE);
  });

  it("keeps a caller's own cancel apart from a timeout", async () => {
    const url = await serve(() => {});
    await expect(fetchWithLimit(url, { signal: AbortSignal.timeout(50) }, 5_000)).rejects.toMatchObject({ name: "TimeoutError" });
  });
});

describe("uploadForm", () => {
  const LIMITS = { silenceMs: 400, confirmMs: 400 };

  function upload(url: string, size: number, onBytesSent?: (bytes: number) => void) {
    const filePath = join(dir, "art.bin");
    writeFileSync(filePath, Buffer.alloc(size, 7));
    return uploadForm({
      url, filePath, fileSize: size, fileName: 'naïve "art".tmp', onBytesSent,
      headers: { Cookie: "id=s" },
      fields: { api: "Upload", path: "/Share/Földer" },
    }, LIMITS);
  }

  async function readAll(req: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks);
  }

  it.each([0, 5, 300_000])("sends the fields and a whole file of %i bytes", async (size) => {
    let form: FormData | undefined;
    const url = await serve(async (req, res) => {
      const body = await readAll(req);
      expect(Number(req.headers["content-length"])).toBe(body.length);
      form = await new Response(body, { headers: { "Content-Type": req.headers["content-type"]! } }).formData();
      res.end('{"success":true}');
    });
    const progress: number[] = [];
    expect(await upload(url, size, (n) => progress.push(n))).toEqual({ status: 200, body: '{"success":true}' });
    expect([form!.get("api"), form!.get("path")]).toEqual(["Upload", "/Share/Földer"]);
    const file = form!.get("file") as File;
    expect(file.name).toBe('naïve "art".tmp');
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.alloc(size, 7))).toBe(true);
    expect(progress.at(-1) ?? 0).toBe(size);
  });

  it("lets a slow upload finish, though it takes longer than the limit", async () => {
    const url = await serve(async (req, res) => {
      let sinceRest = 0;
      for await (const chunk of req) {
        sinceRest += chunk.length;
        if (sinceRest > 4_000_000) {
          sinceRest = 0;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      }
      res.end("done");
    });
    const start = Date.now();
    expect((await upload(url, 40_000_000)).body).toBe("done");
    expect(Date.now() - start).toBeGreaterThan(LIMITS.silenceMs);
  });

  it("stops when the server stops reading halfway", async () => {
    const url = await serve((req) => {
      req.once("data", () => req.pause());
    });
    await expect(upload(url, 60_000_000)).rejects.toThrow("The upload stopped moving");
  });

  it("stops when the server takes the file and never confirms it", async () => {
    const url = await serve((req) => void req.resume());
    await expect(upload(url, 1_000)).rejects.toThrow("did not confirm the upload");
  });

  it("reports a refused connection as it is", async () => {
    const url = await serve(() => {});
    await new Promise((resolve) => server.close(resolve));
    await expect(upload(url, 10)).rejects.toThrow("ECONNREFUSED");
    await serve(() => {});
  });
});
