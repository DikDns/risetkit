import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";
import type { db as rootDb } from "@/server/db";
import { appSettings, papers, references, researches } from "@/server/db/schema";

export const BOUND_ZOTERO_USER_SETTING_KEY = "boundZoteroUserId" as const;

type DbExecutor = typeof rootDb | Parameters<Parameters<typeof rootDb.transaction>[0]>[0];

export async function getBoundZoteroUserId(executor: DbExecutor): Promise<string | null> {
  const [row] = await executor
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, BOUND_ZOTERO_USER_SETTING_KEY))
    .limit(1);
  return typeof row?.value === "string" && row.value.trim().length > 0 ? row.value.trim() : null;
}

export async function setBoundZoteroUserId(executor: DbExecutor, zoteroUserId: string): Promise<void> {
  await executor
    .insert(appSettings)
    .values({
      key: BOUND_ZOTERO_USER_SETTING_KEY,
      value: zoteroUserId,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        value: zoteroUserId,
        updatedAt: new Date(),
      },
    });
}

export async function clearBoundZoteroUserId(executor: DbExecutor): Promise<void> {
  await executor.delete(appSettings).where(eq(appSettings.key, BOUND_ZOTERO_USER_SETTING_KEY));
}

export function parseBoundZoteroUserId(raw: unknown): string | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      value = parsed;
    } catch {
      value = raw;
    }
  }
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function buildZoteroBindingMetaQuery(executor: DbExecutor) {
  return executor
    .select({
      boundRaw: sql<string | null>`(SELECT ${appSettings.value} FROM ${appSettings} WHERE ${appSettings.key} = ${BOUND_ZOTERO_USER_SETTING_KEY} LIMIT 1)`,
      hasLinkedRecords: sql<number>`CASE WHEN EXISTS (SELECT 1 FROM ${references} WHERE ${references.zoteroKey} IS NOT NULL) OR EXISTS (SELECT 1 FROM ${researches} WHERE ${researches.zoteroCollectionKey} IS NOT NULL) OR EXISTS (SELECT 1 FROM ${papers} WHERE ${papers.zoteroCollectionKey} IS NOT NULL) THEN 1 ELSE 0 END`,
    })
    .from(sql`(SELECT 1) AS _dual`);
}

export async function hasZoteroLinkedRecords(executor: DbExecutor): Promise<boolean> {
  const [row] = await buildZoteroBindingMetaQuery(executor);
  return Number(row?.hasLinkedRecords ?? 0) === 1;
}

export async function assertConnectAccountAllowed(
  executor: DbExecutor,
  candidateZoteroUserId: string,
): Promise<void> {
  const [boundZoteroUserId, hasLinked] = await Promise.all([
    getBoundZoteroUserId(executor),
    hasZoteroLinkedRecords(executor),
  ]);
  if (boundZoteroUserId && boundZoteroUserId !== candidateZoteroUserId && hasLinked) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "This workspace already has Zotero-linked records bound to a different Zotero account.",
    });
  }
}

export async function assertConnectionMatchesBinding(
  executor: DbExecutor,
  connectionZoteroUserId: string,
): Promise<void> {
  const boundZoteroUserId = await getBoundZoteroUserId(executor);
  if (boundZoteroUserId && boundZoteroUserId !== connectionZoteroUserId) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Connected Zotero account does not match the bound workspace Zotero account.",
    });
  }
}
