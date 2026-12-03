import { tmpdir } from "node:os";
import { join } from "node:path";

export const APP_PORT = 3105;
export const APP_URL = `http://127.0.0.1:${APP_PORT}`;
export const MOCK_ZOTERO_PORT = 3106;
export const MOCK_ZOTERO_URL = `http://127.0.0.1:${MOCK_ZOTERO_PORT}`;
export const RUNTIME_STATE_PATH = join(tmpdir(), "risetkit-e2e-runtime.json");

export const E2E_OWNER = {
  email: "e2e-owner@example.test",
  name: "E2E Owner",
  password: "RisetKit-E2E-Pass-2026!",
} as const;

export const VALID_ZOTERO_KEY = "zotero-e2e-key-valid-1234";
export const OTHER_ZOTERO_KEY = "zotero-e2e-key-other-9999";

export type E2ERuntimeState = {
  tempDir: string;
  dbPath: string;
  appUrl: string;
  mockZoteroUrl: string;
  authSecret: string;
  encryptionKey: string;
  nextPid: number;
  mockZoteroPid: number;
};
