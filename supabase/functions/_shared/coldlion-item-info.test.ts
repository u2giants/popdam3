import { expect, it, vi } from "vitest";

const queries: string[] = [];
const answers: unknown[][] = [];
vi.mock("./supabase-js.ts", () => ({
  createClient: () => ({
    rpc: async (_: string, { query_text }: { query_text: string }) => (queries.push(query_text), { data: answers.shift(), error: null }),
  }),
}));
vi.stubGlobal("Deno", { env: { get: () => "x" } });
import { getColdLionItemInfo } from "./coldlion.ts";

it("takes the division from a current item only, and the age from any", async () => {
  answers.push(
    [{ created_time: "2024-03-01", division_code: "SP001" }],
    [{ created_time: "2024-03-01", division_code: null }],
    [{ created_time: null, division_code: null }],
  );
  expect(await getColdLionItemInfo("MOVED01")).toEqual({ createdTime: "2024-03-01", divisionCode: "SP001" });
  expect(await getColdLionItemInfo("RETIRED01")).toEqual({ createdTime: "2024-03-01", divisionCode: "" });
  expect(await getColdLionItemInfo("UNKNOWN01")).toBeNull();
  expect(queries[0]).toMatch(/FILTER \(WHERE nc\.id IS NULL\)\)\[1\] AS division_code[\s\S]*LEFT JOIN plm\.item_not_current nc/);
});
