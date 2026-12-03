import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import {
  APP_URL,
  E2E_OWNER,
  MOCK_ZOTERO_URL,
  RUNTIME_STATE_PATH,
  type E2ERuntimeState,
} from "./constants";

export function readRuntimeState(): E2ERuntimeState {
  return JSON.parse(readFileSync(RUNTIME_STATE_PATH, "utf8")) as E2ERuntimeState;
}

export async function signIn(
  page: Page,
  credentials: { email?: string; password?: string } = {},
): Promise<void> {
  const email = credentials.email ?? E2E_OWNER.email;
  const password = credentials.password ?? E2E_OWNER.password;

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export function runSeedOwner(overrides?: { email?: string; name?: string; password?: string }): void {
  const state = readRuntimeState();
  const payload = {
    email: overrides?.email ?? E2E_OWNER.email,
    name: overrides?.name ?? E2E_OWNER.name,
    password: overrides?.password ?? E2E_OWNER.password,
  };
  execFileSync("pnpm", ["seed-owner"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      TURSO_DATABASE_URL: `file:${state.dbPath}`,
      TURSO_AUTH_TOKEN: "",
      AUTH_SECRET: state.authSecret,
      DATA_ENCRYPTION_KEY: state.encryptionKey,
      DATA_ENCRYPTION_KEY_PREV: "",
      TRUST_PROXY: "true",
      PUBLIC_LANDING_ENABLED: "false",
    },
    input: JSON.stringify(payload),
    encoding: "utf8",
    timeout: 30_000,
  });
}

export function runCli(args: string[], token: string): string {
  return execFileSync("node", ["dist/agent/cli/index.js", ...args], {
    env: {
      ...process.env,
      RISETKIT_URL: APP_URL,
      RISETKIT_TOKEN: token,
    },
    encoding: "utf8",
    timeout: 20_000,
  });
}

export async function adminZotero(path: string, body?: unknown): Promise<unknown> {
  const response = await fetch(`${MOCK_ZOTERO_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Mock Zotero admin ${path} failed: ${response.status}`);
  }
  return response.json();
}
