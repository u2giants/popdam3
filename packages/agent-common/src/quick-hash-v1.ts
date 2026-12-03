import { createHash } from "node:crypto";
import { open } from "node:fs/promises";

const QUICK_HASH_CHUNK = 65536;

export interface QuickHashDeps {
  open?: typeof open;
}

/** Stored V1 check-in fingerprint: first and last 64 KiB plus little-endian file size. */
export async function quickHashV1(filePath: string, deps: QuickHashDeps = {}): Promise<string> {
  const openFile = deps.open ?? open;
  const hash = createHash("sha256");
  const fh = await openFile(filePath, "r");
  try {
    const before = await fh.stat();
    const size = before.size;

    const firstBuf = Buffer.alloc(Math.min(QUICK_HASH_CHUNK, size));
    if (firstBuf.length > 0) {
      const { bytesRead } = await fh.read(firstBuf, 0, firstBuf.length, 0);
      if (bytesRead !== firstBuf.length) {
        throw new Error(`File changed while computing quick hash: ${filePath}`);
      }
      hash.update(firstBuf);
    }

    if (size > QUICK_HASH_CHUNK) {
      const lastBuf = Buffer.alloc(Math.min(QUICK_HASH_CHUNK, size));
      const offset = Math.max(0, size - QUICK_HASH_CHUNK);
      const { bytesRead } = await fh.read(lastBuf, 0, lastBuf.length, offset);
      if (bytesRead !== lastBuf.length) {
        throw new Error(`File changed while computing quick hash: ${filePath}`);
      }
      hash.update(lastBuf);
    }

    const after = await fh.stat();
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
      throw new Error(`File changed while computing quick hash: ${filePath}`);
    }

    const sizeBuf = Buffer.alloc(8);
    sizeBuf.writeBigUInt64LE(BigInt(size));
    hash.update(sizeBuf);
  } finally {
    await fh.close();
  }
  return hash.digest("hex");
}
