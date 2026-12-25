// Fetches one product thumbnail for the admin download action. Refuses anything
// that is not a normal-sized, allowed picture, so the reply can be passed on safely.

export const THUMBNAIL_FETCH_TIMEOUT_MS = 15_000;
export const THUMBNAIL_MAX_BYTES = 20 * 1024 * 1024;
export const ALLOWED_THUMBNAIL_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export class ThumbnailFetchError extends Error {
  readonly status: number;

  constructor(message: string, status: number, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ThumbnailFetchError";
    this.status = status;
  }
}

export async function fetchThumbnail(
  url: string,
  timeoutMs = THUMBNAIL_FETCH_TIMEOUT_MS,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string }> {
  const timeoutError = () =>
    new ThumbnailFetchError(`Thumbnail host did not answer within ${timeoutMs / 1000} seconds`, 504);

  let response: Response;
  try {
    // A redirect is refused, not followed, so the second address is never requested.
    response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw isTimeout(e) ? timeoutError() : unreachableError(e);
  }

  // Browsers report a refused redirect as "opaqueredirect"; Node reports the 3xx status.
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    await discardBody(response.body);
    throw new ThumbnailFetchError("Thumbnail host sent a redirect, which is not allowed", 502);
  }
  if (!response.ok) {
    await discardBody(response.body);
    throw new ThumbnailFetchError(`Thumbnail fetch failed: HTTP ${response.status}`, response.status >= 500 ? 502 : 400);
  }

  const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_THUMBNAIL_TYPES.includes(contentType)) {
    await discardBody(response.body);
    throw new ThumbnailFetchError("Thumbnail URL did not return an allowed image type", 400);
  }

  // The declared length is checked first; the byte count below covers a missing or false one.
  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null && Number(declaredLength) > THUMBNAIL_MAX_BYTES) {
    await discardBody(response.body);
    throw tooLargeError();
  }

  const bytes = await readBody(response, timeoutError);
  return { bytes, contentType };
}

async function readBody(response: Response, timeoutError: () => ThumbnailFetchError): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array(0);

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > THUMBNAIL_MAX_BYTES) throw tooLargeError();
      chunks.push(value);
    }
  } catch (e) {
    await discardBody(reader);
    if (e instanceof ThumbnailFetchError) throw e;
    throw isTimeout(e) ? timeoutError() : unreachableError(e);
  }

  // Copy into one buffer so the caller gets a single, plain byte array.
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function tooLargeError(): ThumbnailFetchError {
  return new ThumbnailFetchError(`Thumbnail is larger than the ${THUMBNAIL_MAX_BYTES / 1024 / 1024} MB limit`, 413);
}

function unreachableError(cause: unknown): ThumbnailFetchError {
  return new ThumbnailFetchError("Thumbnail host could not be reached", 502, { cause });
}

// The timeout is a signal, so both connecting and reading the body raise these names.
function isTimeout(e: unknown): boolean {
  const name = (e as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

// Releases the connection. A failure here must not hide the real error, so it is ignored.
async function discardBody(body: { cancel(): Promise<void> } | null | undefined): Promise<void> {
  try {
    await body?.cancel();
  } catch {
    // Ignored on purpose: the refusal is the error that matters.
  }
}
