import { TRPCError } from "@trpc/server";
import { eq, isNotNull } from "drizzle-orm";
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

export async function hasZoteroLinkedRecords(executor: DbExecutor): Promise<boolean> {
  const [linkedRef, linkedResearch, linkedPaper] = await Promise.all([
    executor.select({ id: references.id }).from(references).where(isNotNull(references.zoteroKey)).limit(1),
    executor.select({ id: researches.id }).from(researches).where(isNotNull(researches.zoteroCollectionKey)).limit(1),
    executor.select({ id: papers.id }).from(papers).where(isNotNull(papers.zoteroCollectionKey)).limit(1),
  ]);
  return linkedRef.length > 0 || linkedResearch.length > 0 || linkedPaper.length > 0;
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
