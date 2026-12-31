/**
 * Opt-in log of how many rows an agent's write changed (issue #169).
 * Used by file intake, style-group assignment and the style-guide crawl.
 */
import { emitIndexedWriteReceipt } from "../indexed-write-receipt.ts";

export const INDEXED_WRITE_MEASUREMENT = Deno.env.get("POP_INDEXED_WRITE_MEASUREMENT") === "1";

export function logIndexedWriteResult(table: string, path: string, attempted: number | null, succeeded: number | null): void {
  emitIndexedWriteReceipt(INDEXED_WRITE_MEASUREMENT, table, path, attempted, succeeded);
}
