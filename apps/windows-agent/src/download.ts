/**
 * Download a file, giving up when the other side goes quiet (#2187).
 *
 * The limit is on silence, not on total time: a slow download that keeps moving
 * finishes, and one that stops moving fails instead of holding the updater.
 */

import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const SILENCE_LIMIT_MS = 120_000;

export async function downloadToFile(
  url: string,
  destination: string,
  checkFinalUrl: (url: string) => void,
  silenceLimitMs = SILENCE_LIMIT_MS,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Download stopped: nothing arrived for ${silenceLimitMs / 1000} seconds`));
  }, silenceLimitMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok || !res.body) {
      throw new Error(`Download failed: ${res.status} ${res.statusText}`);
    }
    if (res.url) checkFinalUrl(res.url);

    const noteProgress = new Transform({
      transform(chunk, _encoding, done) {
        timer.refresh();
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(res.body as import("stream/web").ReadableStream),
      noteProgress,
      createWriteStream(destination),
      { signal: controller.signal },
    );
  } catch (e) {
    // The streams report a bare AbortError; the reason says what happened.
    throw controller.signal.aborted ? controller.signal.reason : e;
  } finally {
    clearTimeout(timer);
    controller.abort(); // Release the connection if we stopped before the end.
  }
}
