import { fileURLToPath } from "node:url";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config({
  files: ["src/**/*.{ts,tsx}", "apps/{worker,bridge-agent,windows-agent}/src/**/*.{ts,tsx}"],
  ignores: [
    "**/*.{test,spec,vitest}.{ts,tsx}",
    "**/__tests__/**",
    "src/test/**",
    "apps/*/src/common/**",
  ],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: {
      projectService: true,
      tsconfigRootDir: fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  // Recognize existing hook-rule comments without re-running the basic rules.
  plugins: { "@typescript-eslint": tseslint.plugin, "react-hooks": reactHooks },
  linterOptions: { reportUnusedDisableDirectives: "off" },
  rules: {
    "@typescript-eslint/no-floating-promises": ["warn", {
      // TanStack Query's default refresh contract handles fetch errors.
      allowForKnownSafeCalls: [
        { from: "package", package: "@tanstack/query-core", name: "invalidateQueries" },
      ],
    }],
    "@typescript-eslint/no-misused-promises": ["warn", { checksVoidReturn: { attributes: false } }],
    "@typescript-eslint/await-thenable": "warn",
    "@typescript-eslint/only-throw-error": "warn",
    "@typescript-eslint/no-deprecated": "warn",
  },
});
