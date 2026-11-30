import "dotenv/config";
import { getTableColumns, getTableName, sql } from "drizzle-orm";
import { type SQLiteColumn, type SQLiteTable } from "drizzle-orm/sqlite-core";
import { env } from "@/env";
import { reencryptString } from "@/server/crypto";
import { client, db } from "@/server/db";
import * as schema from "@/server/db/schema";

const ENCRYPTED_COLUMNS = [
  ["researches", schema.researches.id, ["abstract", "sourceDocUrl", "workspacePath", "repoPath", "artifacts"]],
  ["papers", schema.papers.id, ["abstract", "docUrl", "proposedRow"]],
  ["references", schema.references.id, ["abstract", "localPdfPath"]],
  ["paperReferences", schema.paperReferences.id, ["sotaFields", "relevanceNotes"]],
  ["advisingNotes", schema.advisingNotes.id, ["title", "advisor", "summary", "decisions"]],
  ["advisingActionItems", schema.advisingActionItems.id, ["title"]],
  ["zoteroConnections", schema.zoteroConnections.userId, ["apiKey"]],
] as const;

async function rotateColumn(table: SQLiteTable, key: SQLiteColumn, column: SQLiteColumn, aad: string) {
  const tableName = sql.identifier(getTableName(table));
  const id = sql.identifier(key.name);
  const field = sql.identifier(column.name);
  const rows = await db.all<{ id: string; value: string }>(sql`
    SELECT ${id} AS id, ${field} AS value FROM ${tableName} WHERE ${field} IS NOT NULL
  `);

  let changed = 0;
  for (const { id: rowId, value } of rows) {
    const rotated = reencryptString(value, aad);
    if (rotated === value) continue;
    const result = await db.run(sql`
      UPDATE ${tableName} SET ${field} = ${rotated} WHERE ${id} = ${rowId} AND ${field} = ${value}
    `);
    changed += result.rowsAffected;
  }
  return changed;
}

async function rotateAllColumns(onColumnStart: (aad: string) => void) {
  let changed = 0;
  for (const [tableName, keyColumn, columns] of ENCRYPTED_COLUMNS) {
    const table = schema[tableName];
    const fields: Record<string, SQLiteColumn> = getTableColumns(table);
    for (const column of columns) {
      const aad = `${tableName}.${column}`;
      onColumnStart(aad);
      changed += await rotateColumn(table, keyColumn, fields[column], aad);
    }
  }
  return changed;
}

let activeAad: string | undefined;
try {
  if (!env.DATA_ENCRYPTION_KEY_PREV) {
    throw new Error("Set DATA_ENCRYPTION_KEY_PREV before rotating.");
  }
  const changed = await rotateAllColumns((aad) => {
    activeAad = aad;
  });
  console.log(`Re-encrypted ${changed} values.`);
} catch {
  console.error(
    activeAad
      ? `Could not rotate ${activeAad}. Check both keys and the stored values.`
      : "Set DATA_ENCRYPTION_KEY_PREV before rotating.",
  );
  process.exitCode = 1;
} finally {
  client.close();
}
