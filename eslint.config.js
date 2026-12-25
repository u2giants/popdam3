import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/out/**", "shared-db/types/database.types.ts"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
  {
    // A database client without the Database type lets a misspelled column through (#2109).
    // A client typed or cast as `any` is already reported by no-explicit-any above.
    files: ["**/*.{ts,tsx}"],
    // The bridge's listener only receives change notices; it names no column.
    ignores: ["**/*.test.{ts,tsx}", "apps/bridge-agent/src/realtime-watcher.ts"],
    rules: {
      "no-restricted-syntax": [
        "warn",
        {
          selector: "CallExpression[callee.name='createClient']:not([typeArguments])",
          message: "Write createClient<Database>(...), so a misspelled table or column stops the build (#2109).",
        },
        {
          selector: "TSTypeReference[typeName.name='SupabaseClient']:not([typeArguments])",
          message: "Write SupabaseClient<Database>, so a misspelled table or column stops the build (#2109).",
        },
      ],
    },
  },
);
