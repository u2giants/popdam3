import { expect, it, vi } from "vitest";

import { handleStopScan } from "./agent-handlers.ts";
import { serviceClient } from "../service-client.ts";

vi.mock("../service-client.ts", () => ({ serviceClient: vi.fn() }));
vi.mock("../http-server.ts", () => ({ serve: vi.fn() }));

it.each([
  ["stopper", "stopper"],
  ["system", null],
])("records who stopped the scan for %s", async (userId, actorId) => {
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
  const maybeSingle = vi.fn().mockResolvedValue({ data: { value: { status: "claimed", requested_by: "starter" } }, error: null });
  const from = vi.fn((table: string) =>
    table === "admin_config"
      ? { upsert, update, select: () => ({ eq: () => ({ maybeSingle }) }) }
      : { select: vi.fn().mockResolvedValue({ data: [], error: null }) }
  );
  vi.mocked(serviceClient).mockReturnValue({ from } as unknown as ReturnType<typeof serviceClient>);

  expect((await handleStopScan({}, userId)).status).toBe(200);
  expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ key: "SCAN_PROGRESS", updated_by: actorId }));
  expect(update).toHaveBeenCalledWith(expect.objectContaining({
    updated_by: actorId,
    value: expect.objectContaining({ status: "canceled", requested_by: "starter", canceled_by: userId }),
  }));
});
