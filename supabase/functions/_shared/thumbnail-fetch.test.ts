import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { fetchThumbnail, THUMBNAIL_MAX_BYTES, ThumbnailFetchError } from "./thumbnail-fetch";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);

function imageResponse(body: BodyInit, contentType: string, init: ResponseInit = {}): Response {
  return new Response(body, { ...init, headers: { "content-type": contentType, ...(init.headers as Record<string, string>) } });
}

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function expectRefusal(promise: Promise<unknown>, status: number, message: RegExp | string) {
  const error = await promise.then(
    () => {
      throw new Error("expected the thumbnail fetch to be refused");
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ThumbnailFetchError);
  expect((error as ThumbnailFetchError).status).toBe(status);
  expect((error as ThumbnailFetchError).message).toMatch(message);
  return error as ThumbnailFetchError;
}

const servers: Server[] = [];

async function startServer(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it("thumbnail fetch refuses a redirect", async () => {
  let secondAddressRequests = 0;
  const base = await startServer((req, res) => {
    if (req.url === "/thumbnails/second.jpg") {
      secondAddressRequests++;
      res.writeHead(200, { "content-type": "image/jpeg" }).end(Buffer.from(JPEG_BYTES));
      return;
    }
    res.writeHead(302, { location: "/thumbnails/second.jpg" }).end();
  });
  const fetchSpy = vi.spyOn(globalThis, "fetch");

  await expectRefusal(fetchThumbnail(`${base}/thumbnails/first.jpg`), 502, /redirect, which is not allowed/);

  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(fetchSpy.mock.calls[0]?.[1]).toMatchObject({ redirect: "manual" });
  expect(secondAddressRequests).toBe(0);
});

it("thumbnail fetch refuses svg", async () => {
  stubFetch(imageResponse("<svg></svg>", "image/svg+xml"));
  await expectRefusal(fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.svg"), 400, /allowed image type/);
});

it("thumbnail fetch normalizes the content type", async () => {
  stubFetch(imageResponse(JPEG_BYTES, "IMAGE/JPEG; charset=binary"));
  const result = await fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg");
  expect(result.contentType).toBe("image/jpeg");
});

it("thumbnail fetch stops at the size limit", async () => {
  const chunkSize = 1024 * 1024;
  const chunk = new Uint8Array(chunkSize);
  let pulledBytes = 0;
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulledBytes += chunkSize;
      controller.enqueue(chunk);
    },
    cancel() {
      cancelled = true;
    },
  });
  stubFetch(imageResponse(endless, "image/png"));

  await expectRefusal(
    fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/huge.png"),
    413,
    /larger than the 20 MB limit/,
  );

  expect(pulledBytes).toBeLessThanOrEqual(THUMBNAIL_MAX_BYTES + 2 * chunkSize);
  expect(cancelled).toBe(true);
});

it("thumbnail fetch times out", async () => {
  const timeoutMs = 300;
  const timeoutMessage = /Thumbnail host did not answer within 0\.3 seconds/;

  // Connection never answers.
  const silent = await startServer(() => {});
  await expectRefusal(fetchThumbnail(`${silent}/thumbnails/a.jpg`, timeoutMs), 504, timeoutMessage);

  // Headers arrive, then the body never finishes.
  const stalled = await startServer((_req, res) => {
    res.writeHead(200, { "content-type": "image/jpeg" });
    res.write(Buffer.from(JPEG_BYTES.subarray(0, 4)));
  });
  await expectRefusal(fetchThumbnail(`${stalled}/thumbnails/a.jpg`, timeoutMs), 504, timeoutMessage);
});

it("thumbnail fetch refuses a declared length over the limit without reading the body", async () => {
  let pulls = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls++;
      controller.enqueue(JPEG_BYTES);
    },
    cancel() {
      cancelled = true;
    },
  }, { highWaterMark: 0 }); // no read-ahead, so a pull can only come from reading the body
  stubFetch(imageResponse(body, "image/jpeg", { headers: { "content-length": String(THUMBNAIL_MAX_BYTES + 1) } }));

  await expectRefusal(fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg"), 413, /larger than the 20 MB limit/);

  expect(pulls).toBe(0);
  expect(cancelled).toBe(true);
});

it("thumbnail fetch returns a normal jpeg byte for byte", async () => {
  stubFetch(imageResponse(JPEG_BYTES, "image/jpeg"));
  const result = await fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg");
  expect(Array.from(result.bytes)).toEqual(Array.from(JPEG_BYTES));
  expect(result.contentType).toBe("image/jpeg");
});

it("thumbnail fetch maps an http 404 to 400 and a 503 to 502", async () => {
  stubFetch(new Response("missing", { status: 404 }));
  await expectRefusal(fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg"), 400, "Thumbnail fetch failed: HTTP 404");

  stubFetch(new Response("down", { status: 503 }));
  await expectRefusal(fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg"), 502, "Thumbnail fetch failed: HTTP 503");
});

it("thumbnail fetch maps a network failure to 502 and keeps the cause", async () => {
  const original = new TypeError("fetch failed");
  stubFetch(original);

  const error = await expectRefusal(
    fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg"),
    502,
    "Thumbnail host could not be reached",
  );
  expect(error.cause).toBe(original);
});

it("thumbnail fetch refuses a reply with no content type", async () => {
  stubFetch(new Response(JPEG_BYTES));
  await expectRefusal(fetchThumbnail("https://popdam.nyc3.digitaloceanspaces.com/thumbnails/a.jpg"), 400, /allowed image type/);
});
