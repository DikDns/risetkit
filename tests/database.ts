import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterAll, vi } from "vitest";

export function createTestDatabase() {
  let cleanup: (() => void) | undefined;
  afterAll(() => cleanup?.());

  return async function openTestDatabase(key = randomBytes(32).toString("hex")) {
    const directory = mkdtempSync(join(tmpdir(), "risetkit-s0-"));
    cleanup = () => {
      vi.unstubAllEnvs();
      rmSync(directory, { recursive: true, force: true });
    };

    vi.stubEnv("TURSO_DATABASE_URL", `file:${join(directory, "test.db")}`);
    vi.stubEnv("TURSO_AUTH_TOKEN", "");
    vi.stubEnv("AUTH_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("DATA_ENCRYPTION_KEY", key);
    vi.stubEnv("DATA_ENCRYPTION_KEY_PREV", "");
    vi.stubEnv("TRUST_PROXY", "true");
    vi.stubEnv("PUBLIC_LANDING_ENABLED", "false");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("SKIP_ENV_VALIDATION", "");
    vi.stubEnv("DOTENV_CONFIG_PATH", join(directory, ".env"));

    const { client, db } = await import("@/server/db");
    const removeDatabase = cleanup;
    cleanup = () => {
      try {
        client.close();
      } finally {
        removeDatabase();
      }
    };

    await migrate(db, { migrationsFolder: "drizzle" });
    return { client, db };
  };
}

export function runScript(script: "seed-owner" | "reencrypt", input?: object) {
  return execFileSync("pnpm", [script], {
    encoding: "utf8",
    input: input && JSON.stringify(input),
    timeout: 15_000,
  });
}
