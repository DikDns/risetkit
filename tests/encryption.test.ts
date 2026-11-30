import { randomBytes, randomUUID } from "node:crypto";
import { getTableColumns, getTableName, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { beforeAll, expect, it, vi } from "vitest";
import * as schema from "@/server/db/schema";
import { createTestDatabase, runScript } from "./database";

const openTestDatabase = createTestDatabase();
let database: Awaited<ReturnType<typeof openTestDatabase>>;
let legacy: typeof import("@/server/crypto");
let crypto: typeof import("@/server/crypto");

beforeAll(async () => {
  const previousKey = randomBytes(32).toString("hex");
  database = await openTestDatabase(previousKey);
  legacy = await import("@/server/crypto");

  vi.stubEnv("DATA_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("DATA_ENCRYPTION_KEY_PREV", previousKey);
  vi.resetModules();
  crypto = await import("@/server/crypto");
});

it("round-trips real string, empty, null and JSON values under GCM", () => {
  const { encryptString, decryptString, encryptJson, decryptJson } = crypto;
  const aad = "researches.abstract";
  const text = `Sample abstract π ${randomUUID()}`;
  const ciphertext = encryptString(text, aad);
  expect(ciphertext).toMatch(/^v1:/);
  expect(encryptString(text, aad)).not.toBe(ciphertext);
  expect(decryptString(ciphertext, aad)).toBe(text);
  const empty = encryptString("", aad);
  expect(empty).toMatch(/^v1:[^:]+:[^:]+:$/);
  expect(decryptString(empty, aad)).toBe("");
  expect(encryptString(null, aad)).toBeNull();
  expect(decryptString(null, aad)).toBeNull();
  expect(encryptJson(null, aad)).toBeNull();
  expect(decryptJson(null, aad)).toBeNull();
  const artifacts = [{ label: "Sample", type: "link", urlOrPath: "https://example.test" }];
  expect(decryptJson(encryptJson(artifacts, "researches.artifacts"), "researches.artifacts")).toEqual(artifacts);
});

it("rejects modified ciphertext, modified authentication tags and a different column AAD", () => {
  const aad = "researches.abstract";
  const encrypted = crypto.encryptString("Sample text", aad);
  for (const part of [2, 3]) {
    const fields = encrypted.split(":");
    const bytes = Buffer.from(fields[part], "base64url");
    bytes[0] ^= 1;
    fields[part] = bytes.toString("base64url");
    expect(() => crypto.decryptString(fields.join(":"), aad)).toThrow();
  }
  expect(() => crypto.decryptString(encrypted, "papers.abstract")).toThrow();
  expect(() => crypto.decryptString(encrypted, "researches.sourceDocUrl")).toThrow();
});

it("reads with PREV and rotates every ENC column on disk exactly once", async () => {
  const { db } = database;
  const marker = `S0 plaintext ${randomUUID()}`;
  const fixture = <Table extends keyof typeof columns, Field extends (typeof columns)[Table][number]>(
    table: Table,
    field: Field,
    value: string | object = marker,
  ) => legacy.encryptString(typeof value === "string" ? value : JSON.stringify(value), `${table}.${field}`);

  const columns = {
    researches: ["abstract", "sourceDocUrl", "workspacePath", "repoPath", "artifacts"],
    papers: ["abstract", "docUrl", "proposedRow"],
    references: ["abstract", "localPdfPath"],
    paperReferences: ["sotaFields", "relevanceNotes"],
    advisingNotes: ["title", "advisor", "summary", "decisions"],
    advisingActionItems: ["title"],
    zoteroConnections: ["apiKey"],
  } as const;

  await db.insert(schema.researches).values({
    id: "study", slug: "study", title: "Study",
    abstract: fixture("researches", "abstract"),
    sourceDocUrl: fixture("researches", "sourceDocUrl"),
    workspacePath: fixture("researches", "workspacePath"),
    repoPath: fixture("researches", "repoPath"),
    artifacts: fixture("researches", "artifacts", [{ label: marker }]),
  });
  await db.insert(schema.papers).values({
    id: "paper", researchId: "study", title: "Paper",
    abstract: fixture("papers", "abstract"),
    docUrl: fixture("papers", "docUrl"),
    proposedRow: fixture("papers", "proposedRow", { label: marker, values: {} }),
  });
  await db.insert(schema.references).values({
    id: "reference", title: "Reference",
    abstract: fixture("references", "abstract"),
    localPdfPath: fixture("references", "localPdfPath"),
  });
  await db.insert(schema.paperReferences).values({
    paperId: "paper", referenceId: "reference",
    sotaFields: fixture("paperReferences", "sotaFields", { findings: marker }),
    relevanceNotes: fixture("paperReferences", "relevanceNotes"),
  });
  await db.insert(schema.advisingNotes).values({
    id: "note", researchId: "study", sessionDate: "2020-01-01",
    title: fixture("advisingNotes", "title"),
    advisor: fixture("advisingNotes", "advisor"),
    summary: fixture("advisingNotes", "summary"),
    decisions: fixture("advisingNotes", "decisions", [marker]),
  });
  await db.insert(schema.advisingActionItems).values({
    researchId: "study", title: fixture("advisingActionItems", "title"),
  });
  await db.insert(schema.users).values({
    id: "owner", email: "crypto@example.test", name: "Test Owner", passwordHash: "fixture",
  });
  await db.insert(schema.zoteroConnections).values({
    userId: "owner", zoteroUserId: "zotero-user",
    apiKey: fixture("zoteroConnections", "apiKey"), keyLast4: marker.slice(-4),
  });

  async function readCiphertexts() {
    const values = new Map<string, string>();
    for (const tableName of Object.keys(columns) as (keyof typeof columns)[]) {
      const table = schema[tableName];
      const fields: Record<string, SQLiteColumn> = getTableColumns(table);
      for (const column of columns[tableName]) {
        const { name } = fields[column];
        const rows = await db.all<{ value: string }>(sql`
          SELECT ${sql.identifier(name)} AS value FROM ${sql.identifier(getTableName(table))}
        `);
        expect(rows).toHaveLength(1);
        const [{ value }] = rows;
        expect(value).toMatch(/^v1:/);
        expect(value).not.toContain(marker);
        values.set(`${tableName}.${column}`, value);
      }
    }
    return values;
  }

  const before = await readCiphertexts();
  expect(before.size).toBe(18);
  expect(runScript("reencrypt")).toContain("Re-encrypted 18 values.");
  const rotated = await readCiphertexts();
  for (const [aad, oldValue] of before) {
    const newValue = rotated.get(aad)!;
    const plaintext = legacy.decryptString(oldValue, aad);
    expect(plaintext).toContain(marker);
    expect(crypto.decryptString(oldValue, aad)).toBe(plaintext);
    expect(newValue).not.toBe(oldValue);
    expect(crypto.decryptString(newValue, aad)).toBe(plaintext);
  }
  expect(runScript("reencrypt")).toContain("Re-encrypted 0 values.");
  expect(await readCiphertexts()).toEqual(rotated);

  vi.stubEnv("DATA_ENCRYPTION_KEY_PREV", "");
  vi.resetModules();
  const currentOnly = await import("@/server/crypto");
  for (const [aad, value] of rotated) {
    expect(currentOnly.decryptString(value, aad)).toContain(marker);
    expect(() => currentOnly.decryptString(before.get(aad)!, aad)).toThrow();
  }
}, 40_000);
