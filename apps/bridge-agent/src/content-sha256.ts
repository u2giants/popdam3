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
