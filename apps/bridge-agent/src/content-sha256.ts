import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

/** Full-content SHA-256 (hex). Streams the file — no size cap, no partial reads. */
export async function computeContentSha256(filePath: string): Promise<string | null> {
  const hash = createHash("sha256");
  try {
    for await (const chunk of createReadStream(filePath, { signal: AbortSignal.timeout(120_000) })) {
      hash.update(chunk as Buffer);
    }
  } catch {
    return null;
  }
  return hash.digest("hex");
}

/**
 * The full-content hash field for an ingest message. An unchanged file that Windows
 * will render is not read here (#2197): leaving the field out keeps the stored hash.
 */
export async function contentHashForIngest(
  filePath: string,
  file: { unchanged: boolean; deferred: boolean },
  compute = computeContentSha256,
): Promise<{ content_sha256?: string | null }> {
  if (file.unchanged && file.deferred) return {};
  return { content_sha256: await compute(filePath) };
}
