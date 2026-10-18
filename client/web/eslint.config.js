import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import eslintConfigPrettier from "eslint-config-prettier";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  globalIgnores(["dist"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      eslintConfigPrettier,
    ],
    plugins: {
      "simple-import-sort": simpleImportSort,
    },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // Short imports
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",

      // Prevent bad import patterns
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            // Prevent importing from old paths that no longer exist
            {
              group: ["@/lib/*", "@/hooks/*", "@/stores/*", "@/features/*"],
              message: "Use @/shared/* imports instead.",
            },
            // use barrel export
            {
              group: ["@/shared/auth/*/*"],
              message: "Import from @/shared/auth barrel export instead.",
            },
          ],
        },
      ],

      // Code quality
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
    },
  },
]);
