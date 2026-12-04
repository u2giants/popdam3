import { randomUUID } from "node:crypto";
import type { OpState } from "../types.js";

const CHECK_EVERY_MS = 30 * 60_000;
const BUSY = new Set(["running", "queued", "interrupted"]);

export function shouldAutoStartErpClassify(current: OpState | undefined, newItemCount: number): boolean {
  if (current && BUSY.has(current.status)) return false;
  return newItemCount > 0;
}

interface CheckDependencies {
  loadCurrent(): Promise<OpState | undefined>;
  countSince(since: string): Promise<number>;
  persist: typeof import("../operation-loop.js").persistOpState;
  now(): number;
  logger: Pick<typeof import("../logger.js").logger, "info" | "error">;
}

export function createErpClassifyCheck({ loadCurrent, countSince, persist, now: clock, logger }: CheckDependencies) {
  let checking: Promise<void> | null = null;
  let nextCheckAt = 0;

  return function maybeAutoStartErpClassify(): Promise<void> {
    if (checking) return checking;
    if (clock() < nextCheckAt) return Promise.resolve();
    nextCheckAt = clock() + CHECK_EVERY_MS;
    checking = (async () => {
      const current = await loadCurrent();
      if (current && BUSY.has(current.status)) return;
      const since = current?.started_at ?? "1970-01-01T00:00:00Z";
      const count = await countSince(since);
      if (!shouldAutoStartErpClassify(current, count)) return;
      const now = new Date(clock()).toISOString();
      const queued: OpState = {
        status: "queued", cursor: 0, params: { auto: true }, started_at: now, updated_at: now,
        progress: {}, run_id: randomUUID(), queue_position: clock(),
      };
      const ok = await persist("erp-classify", queued, { expectedRevision: current?.state_revision ?? 0 });
      if (ok) logger.info("erp-classify: automatic run queued for new ERP items", { new_items: count, queued: ok });
    })().catch((e) => {
      logger.error("erp-classify: automatic start check failed", { error: e instanceof Error ? e.message : String(e) });
    }).finally(() => { checking = null; });
    return checking;
  };
}
