import { expect, it, vi } from "vitest";
import { FailingDb } from "../failing-db-harness.ts";

const state = vi.hoisted(() => ({ db: undefined as unknown as FailingDb }));
vi.mock("../service-client.ts", () => ({ serviceClient: () => state.db.client }));
vi.mock("../http-server.ts", () => ({ serve: vi.fn() }));

import { handleStopScan } from "./agent-handlers.ts";

it.each([
  ["stopper", "stopper"],
  ["system", null],
])("cancels the scan and records who stopped it for %s", async (userId, actorId) => {
  const scan = { id: "scan-1", kind: "SCAN", status: "taken", taken_by: "agent-1", lease_ends_at: "2999-01-01T00:00:00Z" };
  state.db = new FailingDb({ agent_requests: [scan] });
  expect((await handleStopScan({}, userId)).status).toBe(200);
  expect(state.db.rows("admin_config")).toMatchObject([{ key: "SCAN_PROGRESS", updated_by: actorId, value: { status: "failed" } }]);
  expect(state.db.rows("agent_requests")).toMatchObject([{ status: "cancelled", error: "Stopped by a user." }]);
});
