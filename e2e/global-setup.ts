import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import {
  APP_PORT,
  APP_URL,
  E2E_OWNER,
  MOCK_ZOTERO_PORT,
  MOCK_ZOTERO_URL,
  RUNTIME_STATE_PATH,
  type E2ERuntimeState,
} from "./helpers/constants";

async function waitForHttpOk(url: string, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      if (response.ok) return;
    } catch {
      // Server not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

function killGroup(pid: number | undefined) {
  if (!pid) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    // Already dead.
  }
}

export default async function globalSetup(): Promise<void> {
  const tempDir = mkdtempSync(join(tmpdir(), "risetkit-e2e-"));
  const dbPath = join(tempDir, "e2e.db");
  const authSecret = randomBytes(32).toString("hex");
  const encryptionKey = randomBytes(32).toString("hex");

  const sharedEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
    TURSO_DATABASE_URL: `file:${dbPath}`,
    TURSO_AUTH_TOKEN: "",
    AUTH_SECRET: authSecret,
    DATA_ENCRYPTION_KEY: encryptionKey,
    DATA_ENCRYPTION_KEY_PREV: "",
    TRUST_PROXY: "true",
    PUBLIC_LANDING_ENABLED: "false",
    NEXT_PUBLIC_SITE_URL: "",
    ZOTERO_API_BASE_URL: MOCK_ZOTERO_URL,
    ZOTERO_REQUEST_TIMEOUT_MS: "900",
    ZOTERO_SYNC_PAGE_SIZE: "2",
    MOCK_ZOTERO_PORT: String(MOCK_ZOTERO_PORT),
  };

  const dbClient = createClient({ url: `file:${dbPath}` });
  try {
    await migrate(drizzle(dbClient), { migrationsFolder: "drizzle" });
  } finally {
    dbClient.close();
  }

  execFileSync("pnpm", ["seed-owner"], {
    env: sharedEnv,
    input: JSON.stringify(E2E_OWNER),
    encoding: "utf8",
    timeout: 30_000,
  });

  execFileSync("pnpm", ["build:agent"], {
    env: sharedEnv,
    stdio: "inherit",
    timeout: 60_000,
  });

  execFileSync("pnpm", ["build"], {
    env: sharedEnv,
    stdio: "inherit",
    timeout: 180_000,
  });

  const mockZotero = spawn("pnpm", ["exec", "tsx", "e2e/mock-zotero-server.ts"], {
    env: sharedEnv,
    detached: true,
    stdio: "ignore",
  });
  mockZotero.unref();

  let nextServer: ReturnType<typeof spawn> | null = null;
  try {
    await waitForHttpOk(`${MOCK_ZOTERO_URL}/__admin/health`, 15_000, "mock Zotero server");

    nextServer = spawn("pnpm", ["start", "--hostname", "127.0.0.1", "--port", String(APP_PORT)], {
      env: sharedEnv,
      detached: true,
      stdio: "ignore",
    });
    nextServer.unref();

    await waitForHttpOk(`${APP_URL}/login`, 30_000, "Next.js production server");

    const state: E2ERuntimeState = {
      tempDir,
      dbPath,
      appUrl: APP_URL,
      mockZoteroUrl: MOCK_ZOTERO_URL,
      authSecret,
      encryptionKey,
      nextPid: nextServer.pid ?? 0,
      mockZoteroPid: mockZotero.pid ?? 0,
    };
    writeFileSync(RUNTIME_STATE_PATH, JSON.stringify(state, null, 2), "utf8");
  } catch (error) {
    killGroup(nextServer?.pid);
    killGroup(mockZotero.pid);
    throw error;
  }
}
