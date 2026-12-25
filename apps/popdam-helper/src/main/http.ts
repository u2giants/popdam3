/**
 * Network calls that give up when the other side goes quiet (#2187).
 *
 * Ordinary calls have a limit on their total time. An upload has a limit on
 * silence only, so a large file on a slow connection still finishes.
 */

import { request as httpRequest } from "http";
import { request as httpsRequest } from "https";
import { createReadStream } from "fs";
import { randomBytes } from "crypto";
import { Readable, Transform } from "stream";
import { pipeline } from "stream/promises";

export const REQUEST_LIMIT_MS = 30_000;
const UPLOAD_SILENCE_LIMIT_MS = 120_000;
/** After the last byte, the file server still has to store the file and answer. */
const UPLOAD_CONFIRM_LIMIT_MS = 5 * 60_000;

export const NO_ANSWER_MESSAGE = "The server did not answer. Check your connection and try again.";

/** fetch() that also reads the whole answer within the limit. For small answers only. */
export async function fetchWithLimit(url: string, options: RequestInit = {}, ms = REQUEST_LIMIT_MS): Promise<Response> {
  const limit = AbortSignal.timeout(ms);
  try {
    const res = await fetch(url, {
      ...options,
      signal: options.signal ? AbortSignal.any([options.signal, limit]) : limit,
    });
    const body = await res.arrayBuffer();
    return new Response(body.byteLength > 0 ? body : null, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  } catch (e) {
    if (limit.aborted && !options.signal?.aborted) throw new Error(NO_ANSWER_MESSAGE);
    throw e;
  }
}

export interface UploadRequest {
  url: string;
  headers: Record<string, string>;
  fields: Record<string, string>;
  filePath: string;
  /** Name sent to the server for the file. */
  fileName: string;
  fileSize: number;
  onBytesSent?: (bytes: number) => void;
}

/** Same escaping as fetch() uses for form data. */
function escapeName(name: string): string {
  return name.replace(/\r/g, "%0D").replace(/\n/g, "%0A").replace(/"/g, "%22");
}

/**
 * Send form fields and one file as multipart/form-data, and return the answer.
 * fetch() cannot report how far an upload is, so this writes to the request itself.
 */
export async function uploadForm(
  upload: UploadRequest,
  limits = { silenceMs: UPLOAD_SILENCE_LIMIT_MS, confirmMs: UPLOAD_CONFIRM_LIMIT_MS },
): Promise<{ status: number; body: string }> {
  const boundary = `popdam-${randomBytes(16).toString("hex")}`;
  const head = Buffer.from(
    Object.entries(upload.fields)
      .map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
      .join("") +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${escapeName(upload.fileName)}"\r\n` +
      "Content-Type: application/octet-stream\r\n\r\n",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);

  const stop = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const giveUpAfter = (ms: number, message: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(new Error(message)), ms);
  };
  const expectMovement = () =>
    giveUpAfter(limits.silenceMs, "The upload stopped moving. Check your connection and try again.");

  const send = upload.url.startsWith("https:") ? httpsRequest : httpRequest;
  const req = send(upload.url, {
    method: "POST",
    headers: {
      ...upload.headers,
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "Content-Length": head.length + upload.fileSize + tail.length,
    },
    signal: stop.signal,
  });

  const answer = new Promise<{ status: number; body: string }>((resolve, reject) => {
    req.on("error", reject);
    req.on("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf-8") }));
    });
  });

  let fileBytes = 0;
  async function* content() {
    yield head;
    for await (const chunk of createReadStream(upload.filePath)) {
      yield chunk as Buffer;
      fileBytes += (chunk as Buffer).length;
      upload.onBytesSent?.(fileBytes);
    }
    yield tail;
  }
  const noteMovement = new Transform({
    transform(chunk, _encoding, done) {
      expectMovement();
      done(null, chunk);
    },
  });

  expectMovement();
  const sending = pipeline(Readable.from(content()), noteMovement, req).then(() => {
    giveUpAfter(limits.confirmMs, "The file server did not confirm the upload. Check your connection and try again.");
    return answer;
  });

  try {
    // The server may answer, for example with an error, before it has read everything.
    return await Promise.race([answer, sending]);
  } catch (e) {
    throw stop.signal.aborted ? stop.signal.reason : e;
  } finally {
    clearTimeout(timer);
    sending.catch(() => {/* already reported through the race */});
    req.destroy();
  }
}
