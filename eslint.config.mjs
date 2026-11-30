import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  {
    files: ["src/**/*.{ts,tsx,js,jsx}", "scripts/**/*.{ts,tsx,js,jsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.\\.?(/|$)",
              message: "Use the '@/' path alias instead of relative imports.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "dist/**", "coverage/**", "playwright-report/**", "test-results/**", "next-env.d.ts"]),
]);
