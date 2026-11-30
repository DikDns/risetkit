import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    pool: "forks",
    isolate: true,
    exclude: ["**/node_modules/**", "**/dist/**", "**/.next/**", "e2e/**", "tests/e2e/**", "**/*.spec.ts"],
  },
});
