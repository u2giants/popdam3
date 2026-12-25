// A server that accepts the request and never answers must not hold the caller (#2187).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendBrevoEmail } from "./brevo.ts";
import { deleteSpacesObjects } from "./spaces-delete.ts";

const realTimeout = AbortSignal.timeout.bind(AbortSignal);
let limits: number[];

/** Answers only when the caller gives up. */
const silentServer = () =>
  vi.fn((_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    })
  );

/** Sends headers, then nothing. */
const stallsAfterHeaders = (status: number) => () =>
  vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(init.signal!.reason));
          },
        }),
        { status },
      ),
    )
  );

beforeEach(() => {
  limits = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    limits.push(ms);
    return realTimeout(20);
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("Deno", { env: { get: () => "test-key" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("calls to a server that goes quiet", () => {
  it.each([["never answers", silentServer], ["stops halfway through an error", stallsAfterHeaders(500)]])(
    "email: asks once and says so when Brevo %s",
    async (_name, server) => {
      const request = server();
      vi.stubGlobal("fetch", request);
      const result = await sendBrevoEmail({ to: "a@example.com", subject: "s", htmlContent: "h" });
      expect(result).toEqual({ ok: false, error: "Brevo did not answer within 15 seconds. The email may still arrive." });
      expect(request).toHaveBeenCalledTimes(1);
      expect(limits).toEqual([15_000]);
    },
  );

  it("email: an accepted email counts as sent, even if the rest of the answer never comes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", stallsAfterHeaders(201)());
    const result = await sendBrevoEmail({ to: "a@example.com", subject: "s", htmlContent: "h" });
    expect(result).toMatchObject({ ok: true, httpStatus: 201 });
  });

  it("storage delete: reports the file as failed, never as deleted or missing", async () => {
    vi.stubGlobal("fetch", silentServer());
    const creds = { key: "k", secret: "s", bucket: "b", region: "r" };
    const result = await deleteSpacesObjects(["one.jpg"], creds);
    expect(result.deleted + result.notFound).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(limits).toEqual([15_000]);
  });
});
