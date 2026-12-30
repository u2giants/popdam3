import { expect, it, vi } from "vitest";
import { FailingDb } from "../failing-db-harness.ts";

const state = vi.hoisted(() => ({ db: null as unknown as FailingDb }));
vi.mock("../service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("../http-server.ts", () => ({ serve: vi.fn() }));

import { handleDeleteTiffOriginals } from "./tiff-handlers.ts";

it("queues only kept originals of files that no job is working on (#2543)", async () => {
  const kept = { original_backed_up: true, original_deleted: false };
  state.db = new FailingDb({
    tiff_optimization_queue: [
      { id: "tested", status: "completed", ...kept },
      { id: "rescanned", status: "scanned", ...kept },
      { id: "failed", status: "failed", ...kept },
      { id: "running", status: "processing", ...kept },
      { id: "waiting", status: "queued_process", ...kept },
      { id: "no original", status: "completed", original_backed_up: false, original_deleted: true },
      { id: "gone", status: "completed", original_backed_up: true, original_deleted: true },
      { id: "not chosen", status: "completed", ...kept },
    ],
  });
  const ids = state.db.rows("tiff_optimization_queue").map((r) => r.id).filter((id) => id !== "not chosen");
  const response = await handleDeleteTiffOriginals({ ids });
  expect(await response.json()).toEqual({ ok: true, queued: 3 });
  const queued = state.db.rows("tiff_optimization_queue").filter((r) => r.status === "queued_delete").map((r) => r.id);
  expect(queued).toEqual(["tested", "rescanned", "failed"]);
});
