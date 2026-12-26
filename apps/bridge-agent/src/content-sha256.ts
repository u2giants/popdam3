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
 * The full-content hash field for an ingest message. The whole file is not read when
 * Windows will render it, the server says the record already has a full hash, and the
 * quick hash still matches (#2197): leaving the field out keeps the stored hash. A
 * record without one is read, because nothing else fills it in (#1198).
 */
export async function contentHashForIngest(
  filePath: string,
  quickHash: string,
  stored: { quick_hash: string; has_content_hash?: boolean } | undefined,
  deferred: boolean,
  compute = computeContentSha256,
): Promise<{ content_sha256?: string | null }> {
  if (deferred && stored?.has_content_hash && stored.quick_hash === quickHash) return {};
  return { content_sha256: await compute(filePath) };
}
