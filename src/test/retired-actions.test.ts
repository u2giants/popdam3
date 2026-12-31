import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { serviceSource } from "../../supabase/functions/_shared/service-source";
const read = (path: string) => readFileSync(path, "utf8");
it("retains worker classification and removes only its retired HTTP stub", () => {
  expect(serviceSource("admin")).not.toContain("handleClassifyErpCategories");
  expect(serviceSource("admin")).not.toContain('"classify-erp-categories"');
  expect(read("apps/worker/src/operation-dispatch.ts")).toContain('"erp-classify": (op, canApplyErpResults) => handleClassifyErpCategories');
});
it("has no no-op Helper logs route or unused client", () => {
  expect(read("supabase/functions/helper-api/index.ts")).not.toContain('"/logs"');
  expect(read("apps/popdam-helper/src/main/damClient.ts")).not.toContain("sendLog");
});
