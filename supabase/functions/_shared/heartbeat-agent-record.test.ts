import { describe, expect, it } from "vitest";
import { run } from "./heartbeat-test-harness.ts";

// The heartbeat shares the agent status record with every administrator command (#2053).
describe("heartbeat and the agent status record", () => {
  it("heartbeat does not write when the agent read fails", async () => {
    const { response, writes } = await run({ counters: {} }, "windows-render", {}, { failRead: 1 });
    expect(response.status).toBe(500);
    expect(writes).toEqual([]);
  });

  it("answers 404 and writes nothing when the agent does not exist", async () => {
    const { response, writes } = await run({ counters: {} }, "windows-render", {}, { missingAgent: true });
    expect(response.status).toBe(404);
    expect(writes).toEqual([]);
  });

  it.each([1, 2])("answers 500 when write %i of the record fails", async (failWrite) => {
    const { response } = await run({ counters: {} }, "windows-render", {}, { failWrite });
    expect(response.status).toBe(500);
    expect(response.commands).toBeUndefined();
  });
});
