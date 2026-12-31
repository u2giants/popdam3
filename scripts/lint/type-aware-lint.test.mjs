import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

test("type-aware lint reports a forgotten promise and permits query invalidation", async () => {
  const lint = new ESLint({ overrideConfigFile: "eslint.types.config.js" });
  const [result] = await lint.lintText(
    [
      'import { QueryClient } from "@tanstack/react-query";',
      'Promise.resolve("forgotten");',
      'new QueryClient().invalidateQueries({ queryKey: ["fixture"] });',
    ].join("\n"),
    { filePath: "src/main.tsx" },
  );

  assert.equal(result.errorCount, 0);
  assert.deepEqual(result.messages.map(({ ruleId, severity, line }) => ({ ruleId, severity, line })), [
    { ruleId: "@typescript-eslint/no-floating-promises", severity: 1, line: 2 },
  ]);
});
