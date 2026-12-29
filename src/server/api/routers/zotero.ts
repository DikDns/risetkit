import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { createTRPCRouter, protectedProcedure, webOnlyProcedure } from "@/server/api/trpc";
import { writeAuditLog } from "@/server/audit";
import { decryptString, encryptString } from "@/server/crypto";
import type { db as rootDb } from "@/server/db";
import { paperReferences, papers, references, zoteroConnections, zoteroSyncState } from "@/server/db/schema";
import {
  assertConnectAccountAllowed,
  assertConnectionMatchesBinding,
  buildZoteroBindingMetaQuery,
  clearBoundZoteroUserId,
  getBoundZoteroUserId,
  hasZoteroLinkedRecords,
  parseBoundZoteroUserId,
  setBoundZoteroUserId,
} from "@/server/zotero/account-binding";
import {
  createZoteroClient,
  ZoteroApiError,
  ZoteroRateLimitError,
  ZoteroTimeoutError,
  type ZoteroClient,
} from "@/server/zotero/client";
import {
  DEFAULT_SYNC_BUDGET_MS,
  DEFAULT_SYNC_PAGE_SIZE,
  LIBRARY_SCOPE_KEY,
  syncZoteroCollection,
  upsertZoteroReferenceBatch,
  ZoteroSubcollectionCapError,
} from "@/server/zotero/sync";
import {
  buildZoteroCreatePayload,
  buildZoteroPatchPayload,
  dedupeStrings,
  isBibliographicZoteroItem,
  mapZoteroItemToReference,
  normalizeDoi,
} from "@/server/zotero/venue-map";

const ZOTERO_API_KEY_AAD = "zoteroConnections.apiKey";
const REFERENCE_ABSTRACT_AAD = "references.abstract";
const PAPER_REF_RELEVANCE_AAD = "paperReferences.relevanceNotes";
const ZOTERO_KEY_PATTERN = /^[A-Za-z0-9]{8}$/;

const apiKeyInputSchema = z.object({
  apiKey: z.string().trim().min(10).max(256),
});

const syncCollectionInputSchema = z.object({
  collectionKey: z.string().trim().min(1).max(32).optional(),
  paperId: z.string().trim().min(1).max(64).optional(),
  autoLink: z.boolean().default(true),
  includeSubcollections: z.boolean().default(false),
  recursive: z.boolean().default(false),
  force: z.boolean().default(false),
  forceOverwrite: z.boolean().optional(),
  checkpoint: z
    .object({
      nextScopeIndex: z.number().int().min(0),
      nextStart: z.number().int().min(0),
      processed: z.number().int().min(0),
    })
    .optional(),
});

const searchRemoteInputSchema = z.object({
  query: z.string().trim().min(1).max(200),
  collectionKey: z.string().trim().min(1).max(32).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

const importRemoteItemInputSchema = z.object({
  zoteroKey: z.string().trim().regex(ZOTERO_KEY_PATTERN, "Zotero item key must be 8 characters."),
  paperId: z.string().trim().min(1).max(64).optional(),
  autoLink: z.boolean().default(true),
});

const pushReferenceInputSchema = z.object({
  referenceId: z.string().trim().min(1).max(64),
  collectionKeys: z.array(z.string().trim().min(1).max(32)).optional(),
  tags: z.array(z.string().trim().min(1).max(128)).optional(),
  expectedZoteroVersion: z.number().int().nonnegative().optional(),
  existingRemoteDate: z.string().max(128).optional(),
  writeToken: z.string().trim().min(16).max(64).optional(),
});

const discardLocalEditsInputSchema = z.object({
  referenceId: z.string().trim().min(1).max(64),
});

const trashRemoteItemInputSchema = z.object({
  referenceId: z.string().trim().min(1).max(64),
  confirmZoteroKey: z.string().trim().regex(ZOTERO_KEY_PATTERN, "Confirmation key must be 8 characters."),
});

export type ZoteroRouterOptions = {
  client?: ZoteroClient;
  syncBudgetMs?: number;
  syncPageSize?: number;
  now?: () => number;
};

function mapZoteroError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  if (error instanceof ZoteroSubcollectionCapError) {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message, cause: error });
  }
  if (error instanceof ZoteroRateLimitError) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: error.message, cause: error });
  }
  if (error instanceof ZoteroTimeoutError) {
    throw new TRPCError({ code: "TIMEOUT", message: error.message, cause: error });
  }
  if (error instanceof ZoteroApiError) {
    if (error.status === 401 || error.status === 403) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Zotero API key is invalid or unauthorized." });
    }
    if (error.status === 404) {
      throw new TRPCError({ code: "NOT_FOUND", message: error.message });
    }
    throw new TRPCError({ code: "BAD_GATEWAY", message: error.message });
  }
  throw error;
}

function assertRequiredKeyScopes(info: { hasLibrary: boolean; hasWrite: boolean }): void {
  if (!info.hasLibrary || !info.hasWrite) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Zotero API key must grant both library read and write access.",
    });
  }
}

async function loadVerifiedConnection(db: typeof rootDb, userId: string) {
  const [connection] = await db
    .select()
    .from(zoteroConnections)
    .where(eq(zoteroConnections.userId, userId))
    .limit(1);

  if (!connection) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Zotero is not connected. Connect your Zotero API key in Settings first.",
    });
  }

  await assertConnectionMatchesBinding(db, connection.zoteroUserId);
  const apiKey = decryptString(connection.apiKey, ZOTERO_API_KEY_AAD);
  return { connection, apiKey };
}

export function createZoteroRouter(options: ZoteroRouterOptions = {}) {
  const getClient = () => options.client ?? createZoteroClient();
  const syncBudgetMs = options.syncBudgetMs ?? DEFAULT_SYNC_BUDGET_MS;
  const envPageSize = Number(process.env.ZOTERO_SYNC_PAGE_SIZE);
  const syncPageSize =
    options.syncPageSize ??
    (Number.isFinite(envPageSize) && envPageSize > 0 ? envPageSize : DEFAULT_SYNC_PAGE_SIZE);
  const now = options.now ?? (() => Date.now());

  return createTRPCRouter({
    status: protectedProcedure.query(async ({ ctx }) => {
      const [connectionRows, metaRows] = await ctx.db.batch([
        ctx.db
          .select({
            authMethod: zoteroConnections.authMethod,
            zoteroUserId: zoteroConnections.zoteroUserId,
            zoteroUsername: zoteroConnections.zoteroUsername,
            keyLast4: zoteroConnections.keyLast4,
            lastVerifiedAt: zoteroConnections.lastVerifiedAt,
            updatedAt: zoteroConnections.updatedAt,
          })
          .from(zoteroConnections)
          .where(eq(zoteroConnections.userId, ctx.auth.userId))
          .limit(1),
        buildZoteroBindingMetaQuery(ctx.db),
      ]);

      const connection = connectionRows[0] ?? null;
      const meta = metaRows[0];
      return {
        connected: connection !== null,
        authMethod: connection?.authMethod ?? null,
        zoteroUserId: connection?.zoteroUserId ?? null,
        zoteroUsername: connection?.zoteroUsername ?? null,
        keyLast4: connection?.keyLast4 ?? null,
        lastVerifiedAt: connection?.lastVerifiedAt ?? null,
        updatedAt: connection?.updatedAt ?? null,
        boundZoteroUserId: parseBoundZoteroUserId(meta?.boundRaw),
        hasLinkedRecords: Number(meta?.hasLinkedRecords ?? 0) === 1,
      };
    }),

    connect: webOnlyProcedure.input(apiKeyInputSchema).mutation(async ({ ctx, input }) => {
      const client = getClient();
      const keyInfo = await client.verifyKey(input.apiKey).catch(mapZoteroError);
      assertRequiredKeyScopes(keyInfo);

      await assertConnectAccountAllowed(ctx.db, keyInfo.zoteroUserId);

      const verifiedAt = new Date(now());
      const encryptedKey = encryptString(input.apiKey, ZOTERO_API_KEY_AAD);
      const keyLast4 = input.apiKey.slice(-4);

      await ctx.db.transaction(
        async (tx) => {
          await assertConnectAccountAllowed(tx, keyInfo.zoteroUserId);
          await tx
            .insert(zoteroConnections)
            .values({
              userId: ctx.auth.userId,
              authMethod: "api_key",
              zoteroUserId: keyInfo.zoteroUserId,
              zoteroUsername: keyInfo.zoteroUsername,
              apiKey: encryptedKey,
              keyLast4,
              lastVerifiedAt: verifiedAt,
              updatedAt: verifiedAt,
            })
            .onConflictDoUpdate({
              target: zoteroConnections.userId,
              set: {
                authMethod: "api_key",
                zoteroUserId: keyInfo.zoteroUserId,
                zoteroUsername: keyInfo.zoteroUsername,
                apiKey: encryptedKey,
                keyLast4,
                lastVerifiedAt: verifiedAt,
                updatedAt: verifiedAt,
              },
            });

          await setBoundZoteroUserId(tx, keyInfo.zoteroUserId);
        },
        { behavior: "immediate" },
      );

      return {
        connected: true,
        zoteroUserId: keyInfo.zoteroUserId,
        zoteroUsername: keyInfo.zoteroUsername,
        keyLast4,
        lastVerifiedAt: verifiedAt,
        boundZoteroUserId: keyInfo.zoteroUserId,
      };
    }),

    testConnection: webOnlyProcedure.mutation(async ({ ctx }) => {
      const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);
      const client = getClient();
      const keyInfo = await client.verifyKey(apiKey).catch(mapZoteroError);
      assertRequiredKeyScopes(keyInfo);

      if (keyInfo.zoteroUserId !== connection.zoteroUserId) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Stored Zotero API key no longer matches the connected Zotero account.",
        });
      }

      const verifiedAt = new Date(now());
      await ctx.db
        .update(zoteroConnections)
        .set({
          zoteroUsername: keyInfo.zoteroUsername,
          lastVerifiedAt: verifiedAt,
          updatedAt: verifiedAt,
        })
        .where(eq(zoteroConnections.userId, ctx.auth.userId));

      return {
        ok: true,
        zoteroUserId: keyInfo.zoteroUserId,
        zoteroUsername: keyInfo.zoteroUsername,
        hasLibrary: keyInfo.hasLibrary,
        hasWrite: keyInfo.hasWrite,
        lastVerifiedAt: verifiedAt,
      };
    }),

    replaceKey: webOnlyProcedure.input(apiKeyInputSchema).mutation(async ({ ctx, input }) => {
      const [existing] = await ctx.db
        .select()
        .from(zoteroConnections)
        .where(eq(zoteroConnections.userId, ctx.auth.userId))
        .limit(1);

      if (!existing) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Zotero is not connected. Connect an account before replacing the key.",
        });
      }

      const boundUserId = (await getBoundZoteroUserId(ctx.db)) ?? existing.zoteroUserId;
      const client = getClient();
      const keyInfo = await client.verifyKey(input.apiKey).catch(mapZoteroError);
      assertRequiredKeyScopes(keyInfo);

      if (keyInfo.zoteroUserId !== boundUserId) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "Replacement API key must belong to the same bound Zotero account.",
        });
      }

      const verifiedAt = new Date(now());
      const encryptedKey = encryptString(input.apiKey, ZOTERO_API_KEY_AAD);
      const keyLast4 = input.apiKey.slice(-4);

      await ctx.db
        .update(zoteroConnections)
        .set({
          zoteroUsername: keyInfo.zoteroUsername,
          apiKey: encryptedKey,
          keyLast4,
          lastVerifiedAt: verifiedAt,
          updatedAt: verifiedAt,
        })
        .where(eq(zoteroConnections.userId, ctx.auth.userId));

      return {
        connected: true,
        zoteroUserId: keyInfo.zoteroUserId,
        zoteroUsername: keyInfo.zoteroUsername,
        keyLast4,
        lastVerifiedAt: verifiedAt,
      };
    }),

    disconnect: webOnlyProcedure.mutation(async ({ ctx }) => {
      const hasLinked = await ctx.db.transaction(
        async (tx) => {
          await tx.delete(zoteroConnections).where(eq(zoteroConnections.userId, ctx.auth.userId));
          await tx.delete(zoteroSyncState).where(eq(zoteroSyncState.userId, ctx.auth.userId));
          const linked = await hasZoteroLinkedRecords(tx);
          if (!linked) {
            await clearBoundZoteroUserId(tx);
          }
          return linked;
        },
        { behavior: "immediate" },
      );

      return {
        ok: true,
        boundZoteroUserIdRetained: hasLinked,
      };
    }),

    listCollections: protectedProcedure.query(async ({ ctx }) => {
      const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);
      const client = getClient();
      const rawCollections = await client
        .listCollections(connection.zoteroUserId, apiKey)
        .catch(mapZoteroError);

      return {
        collections: rawCollections.map((collection) => ({
          key: collection.key,
          name: collection.data.name,
          parentCollection:
            typeof collection.data.parentCollection === "string" && collection.data.parentCollection.length > 0
              ? collection.data.parentCollection
              : null,
          numItems: collection.meta?.numItems ?? 0,
          numCollections: collection.meta?.numCollections ?? 0,
        })),
      };
    }),

    syncCollection: protectedProcedure.input(syncCollectionInputSchema).mutation(async ({ ctx, input }) => {
      const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);

      if (input.paperId) {
        const [paper] = await ctx.db
          .select({ id: papers.id })
          .from(papers)
          .where(eq(papers.id, input.paperId))
          .limit(1);
        if (!paper) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Target paper was not found." });
        }
      }

      const scopeKey = input.collectionKey ?? LIBRARY_SCOPE_KEY;
      const [priorCursor] = await ctx.db
        .select({ lastSyncedAt: zoteroSyncState.lastSyncedAt })
        .from(zoteroSyncState)
        .where(and(eq(zoteroSyncState.userId, ctx.auth.userId), eq(zoteroSyncState.scopeKey, scopeKey)))
        .limit(1);

      const allowDeepTree = input.recursive && ctx.auth.type === "api_token";
      const result = await syncZoteroCollection({
        db: ctx.db,
        client: getClient(),
        userId: ctx.auth.userId,
        zoteroUserId: connection.zoteroUserId,
        apiKey,
        collectionKey: input.collectionKey,
        paperId: input.paperId,
        autoLink: input.autoLink,
        includeSubcollections: input.includeSubcollections,
        recursive: allowDeepTree,
        force: input.force,
        forceOverwrite: input.forceOverwrite,
        checkpoint: input.checkpoint,
        budgetMs: syncBudgetMs,
        pageSize: syncPageSize,
        now,
      }).catch(mapZoteroError);

      if (ctx.auth.type === "api_token") {
        await writeAuditLog({
          actorType: "api_token",
          action: "agent_mutation",
          userId: ctx.auth.userId,
          tokenPrefix: ctx.auth.tokenPrefix,
          target: input.paperId ? { type: "paper", id: input.paperId } : undefined,
        });
      }

      const [updatedCursor] = await ctx.db
        .select({ lastSyncedAt: zoteroSyncState.lastSyncedAt })
        .from(zoteroSyncState)
        .where(and(eq(zoteroSyncState.userId, ctx.auth.userId), eq(zoteroSyncState.scopeKey, scopeKey)))
        .limit(1);

      return {
        ...result,
        previousSyncedAt: priorCursor?.lastSyncedAt ?? null,
        lastSyncedAt: updatedCursor?.lastSyncedAt ?? priorCursor?.lastSyncedAt ?? null,
      };
    }),

    searchRemote: protectedProcedure.input(searchRemoteInputSchema).query(async ({ ctx, input }) => {
      const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);
      const client = getClient();
      const rawItems = await client
        .searchItems(connection.zoteroUserId, apiKey, {
          query: input.query,
          collectionKey: input.collectionKey,
          limit: input.limit,
        })
        .catch(mapZoteroError);

      const mapped = rawItems
        .filter((item) => isBibliographicZoteroItem(item.data.itemType))
        .map(mapZoteroItemToReference);

      const keys = dedupeStrings(mapped.map((item) => item.zoteroKey));
      const existingByKeyRows =
        keys.length > 0
          ? await ctx.db
              .select({ id: references.id, zoteroKey: references.zoteroKey })
              .from(references)
              .where(inArray(references.zoteroKey, keys))
          : [];
      const keyMap = new Map(existingByKeyRows.map((row) => [row.zoteroKey!, row.id]));

      const localOnlyRows = await ctx.db
        .select({ id: references.id, doi: references.doi })
        .from(references)
        .where(and(isNull(references.zoteroKey), sql`${references.doi} IS NOT NULL`));
      const doiMap = new Map<string, string>();
      for (const row of localOnlyRows) {
        const normalized = normalizeDoi(row.doi);
        if (normalized && !doiMap.has(normalized)) {
          doiMap.set(normalized, row.id);
        }
      }

      return {
        items: mapped.map((item) => {
          const byKey = keyMap.get(item.zoteroKey);
          const byDoi = !byKey && item.doi ? doiMap.get(item.doi) : undefined;
          return {
            ...item,
            existingReferenceId: byKey ?? byDoi ?? null,
            matchType: byKey ? ("zotero_key" as const) : byDoi ? ("doi" as const) : null,
          };
        }),
      };
    }),

    importRemoteItem: protectedProcedure
      .input(importRemoteItemInputSchema)
      .mutation(async ({ ctx, input }) => {
        const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);

        if (input.paperId) {
          const [paper] = await ctx.db
            .select({ id: papers.id })
            .from(papers)
            .where(eq(papers.id, input.paperId))
            .limit(1);
          if (!paper) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Target paper was not found." });
          }
        }

        const client = getClient();
        const remoteItem = await client
          .fetchItem(connection.zoteroUserId, apiKey, input.zoteroKey)
          .catch(mapZoteroError);

        if (!remoteItem) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Zotero item was not found." });
        }
        if (!isBibliographicZoteroItem(remoteItem.data.itemType)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Selected Zotero item is not a bibliographic reference.",
          });
        }

        const mapped = mapZoteroItemToReference(remoteItem);
        const batchStats = await upsertZoteroReferenceBatch(ctx.db, [mapped], {
          forceOverwrite: false,
          nowDate: new Date(now()),
        });
        const referenceId = batchStats.touchedReferenceIds[0];
        if (!referenceId) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not import Zotero item." });
        }

        let linked = false;
        if (input.paperId && input.autoLink) {
          const inserted = await ctx.db
            .insert(paperReferences)
            .values({
              paperId: input.paperId,
              referenceId,
              relevanceNotes: encryptString("", PAPER_REF_RELEVANCE_AAD),
            })
            .onConflictDoNothing({ target: [paperReferences.paperId, paperReferences.referenceId] })
            .returning({ id: paperReferences.id });
          linked = inserted.length > 0;
        }

        if (ctx.auth.type === "api_token") {
          await writeAuditLog({
            actorType: "api_token",
            action: "agent_mutation",
            userId: ctx.auth.userId,
            tokenPrefix: ctx.auth.tokenPrefix,
            target: { type: "reference", id: referenceId },
          });
        }

        return {
          referenceId,
          status:
            batchStats.added > 0
              ? ("added" as const)
              : batchStats.updated > 0
                ? ("updated" as const)
                : ("existing" as const),
          linked,
        };
      }),

    pushReference: protectedProcedure.input(pushReferenceInputSchema).mutation(async ({ ctx, input }) => {
      const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);
      const [reference] = await ctx.db
        .select()
        .from(references)
        .where(eq(references.id, input.referenceId))
        .limit(1);

      if (!reference) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Reference was not found." });
      }

      const decryptedAbstract = decryptString(reference.abstract, REFERENCE_ABSTRACT_AAD);
      const client = getClient();
      const nowDate = new Date(now());

      if (!reference.zoteroKey) {
        const createPayload = buildZoteroCreatePayload(
          {
            ...reference,
            abstract: decryptedAbstract,
          },
          {
            collectionKeys: input.collectionKeys,
            tags: input.tags,
          },
        );
        const created = await client
          .createItem(connection.zoteroUserId, apiKey, createPayload, input.writeToken)
          .catch(mapZoteroError);

        const createdMapped = mapZoteroItemToReference(created.item);
        const nextCollections = dedupeStrings(
          input.collectionKeys ?? createdMapped.zoteroCollectionKeys,
        );
        const nextTags = dedupeStrings(input.tags ?? createdMapped.tags);

        await ctx.db
          .update(references)
          .set({
            zoteroKey: createdMapped.zoteroKey,
            zoteroUrl: createdMapped.zoteroUrl,
            zoteroVersion: createdMapped.zoteroVersion,
            zoteroCollectionKeys: nextCollections,
            tags: nextTags,
            zoteroDeleted: false,
            locallyModifiedAt: null,
            lastSyncedAt: nowDate,
            updatedAt: nowDate,
          })
          .where(eq(references.id, reference.id));

        if (ctx.auth.type === "api_token") {
          await writeAuditLog({
            actorType: "api_token",
            action: "agent_mutation",
            userId: ctx.auth.userId,
            tokenPrefix: ctx.auth.tokenPrefix,
            target: { type: "reference", id: reference.id },
          });
        }

        return {
          status: "ok" as const,
          referenceId: reference.id,
          zoteroKey: createdMapped.zoteroKey,
          zoteroUrl: createdMapped.zoteroUrl,
          zoteroVersion: createdMapped.zoteroVersion,
          writeToken: created.writeToken,
        };
      }

      const patchPayload = buildZoteroPatchPayload(
        {
          ...reference,
          abstract: decryptedAbstract,
        },
        {
          collectionKeys: input.collectionKeys,
          tags: input.tags,
          existingRemoteData:
            input.existingRemoteDate !== undefined
              ? {
                  key: reference.zoteroKey,
                  version: input.expectedZoteroVersion ?? reference.zoteroVersion ?? 0,
                  itemType: reference.itemType,
                  date: input.existingRemoteDate,
                }
              : undefined,
        },
      );

      const expectedVersion = input.expectedZoteroVersion ?? reference.zoteroVersion ?? 0;
      const patchResult = await client
        .patchItem(connection.zoteroUserId, apiKey, reference.zoteroKey, expectedVersion, patchPayload)
        .catch(mapZoteroError);

      if (patchResult.status === "conflict_412") {
        return {
          status: "conflict_412" as const,
          referenceId: reference.id,
          remoteItem: patchResult.remoteItem ? mapZoteroItemToReference(patchResult.remoteItem) : null,
          remoteDate: patchResult.remoteItem?.data.date ?? null,
          localReference: {
            id: reference.id,
            zoteroKey: reference.zoteroKey,
            zoteroUrl: reference.zoteroUrl,
            zoteroVersion: reference.zoteroVersion,
            zoteroCollectionKeys: reference.zoteroCollectionKeys,
            itemType: reference.itemType,
            title: reference.title,
            authors: reference.authors,
            year: reference.year,
            venue: reference.venue,
            volume: reference.volume,
            issue: reference.issue,
            pages: reference.pages,
            doi: reference.doi,
            url: reference.url,
            abstract: decryptedAbstract,
            tags: reference.tags,
            locallyModifiedAt: reference.locallyModifiedAt,
          },
        };
      }

      await ctx.db
        .update(references)
        .set({
          zoteroVersion: patchResult.zoteroVersion,
          zoteroCollectionKeys: input.collectionKeys
            ? dedupeStrings(input.collectionKeys)
            : reference.zoteroCollectionKeys,
          tags: input.tags ? dedupeStrings(input.tags) : reference.tags,
          locallyModifiedAt: null,
          lastSyncedAt: nowDate,
          updatedAt: nowDate,
        })
        .where(eq(references.id, reference.id));

      if (ctx.auth.type === "api_token") {
        await writeAuditLog({
          actorType: "api_token",
          action: "agent_mutation",
          userId: ctx.auth.userId,
          tokenPrefix: ctx.auth.tokenPrefix,
          target: { type: "reference", id: reference.id },
        });
      }

      return {
        status: "ok" as const,
        referenceId: reference.id,
        zoteroKey: reference.zoteroKey,
        zoteroUrl: reference.zoteroUrl,
        zoteroVersion: patchResult.zoteroVersion,
        writeToken: null,
      };
    }),

    discardLocalEdits: protectedProcedure
      .input(discardLocalEditsInputSchema)
      .mutation(async ({ ctx, input }) => {
        const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);
        const [reference] = await ctx.db
          .select()
          .from(references)
          .where(eq(references.id, input.referenceId))
          .limit(1);

        if (!reference) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Reference was not found." });
        }
        if (!reference.zoteroKey) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot discard local edits for a reference that is not linked to Zotero.",
          });
        }

        const client = getClient();
        const remoteItem = await client
          .fetchItem(connection.zoteroUserId, apiKey, reference.zoteroKey)
          .catch(mapZoteroError);

        if (!remoteItem) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Remote Zotero item was not found.",
          });
        }

        const mapped = mapZoteroItemToReference(remoteItem);
        const nowDate = new Date(now());
        const encryptedAbstract =
          mapped.abstract !== null ? encryptString(mapped.abstract, REFERENCE_ABSTRACT_AAD) : null;

        await ctx.db
          .update(references)
          .set({
            zoteroUrl: mapped.zoteroUrl,
            zoteroVersion: mapped.zoteroVersion,
            zoteroCollectionKeys: mapped.zoteroCollectionKeys,
            itemType: mapped.itemType,
            title: mapped.title,
            authors: mapped.authors,
            year: mapped.year,
            venue: mapped.venue,
            volume: mapped.volume,
            issue: mapped.issue,
            pages: mapped.pages,
            doi: mapped.doi,
            url: mapped.url,
            abstract: encryptedAbstract,
            tags: mapped.tags,
            zoteroDeleted: mapped.zoteroDeleted,
            locallyModifiedAt: null,
            lastSyncedAt: nowDate,
            updatedAt: nowDate,
          })
          .where(eq(references.id, reference.id));

        if (ctx.auth.type === "api_token") {
          await writeAuditLog({
            actorType: "api_token",
            action: "agent_mutation",
            userId: ctx.auth.userId,
            tokenPrefix: ctx.auth.tokenPrefix,
            target: { type: "reference", id: reference.id },
          });
        }

        return {
          status: "ok" as const,
          referenceId: reference.id,
          zoteroKey: reference.zoteroKey,
          zoteroVersion: mapped.zoteroVersion,
          title: mapped.title,
          locallyModifiedAt: null,
        };
      }),

    trashRemoteItem: webOnlyProcedure
      .input(trashRemoteItemInputSchema)
      .mutation(async ({ ctx, input }) => {
        const { connection, apiKey } = await loadVerifiedConnection(ctx.db, ctx.auth.userId);
        const [reference] = await ctx.db
          .select()
          .from(references)
          .where(eq(references.id, input.referenceId))
          .limit(1);

        if (!reference) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Reference was not found." });
        }
        if (!reference.zoteroKey) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Reference is not linked to a Zotero item.",
          });
        }
        if (input.confirmZoteroKey !== reference.zoteroKey) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Confirmation Zotero key does not match this reference.",
          });
        }

        const client = getClient();
        const result = await client
          .trashItem(connection.zoteroUserId, apiKey, reference.zoteroKey, reference.zoteroVersion ?? 0)
          .catch(mapZoteroError);

        const nowDate = new Date(now());

        if (result.status === "conflict_412") {
          if (result.remoteItem?.data.deleted) {
            await ctx.db
              .update(references)
              .set({
                zoteroDeleted: true,
                zoteroVersion: result.remoteItem.version,
                lastSyncedAt: nowDate,
                updatedAt: nowDate,
              })
              .where(eq(references.id, reference.id));
            return {
              status: "ok" as const,
              referenceId: reference.id,
              zoteroKey: reference.zoteroKey,
              zoteroVersion: result.remoteItem.version,
              zoteroDeleted: true,
            };
          }
          throw new TRPCError({
            code: "CONFLICT",
            message: "Remote Zotero item changed since last sync. Sync or review before trashing.",
          });
        }

        await ctx.db
          .update(references)
          .set({
            zoteroDeleted: true,
            zoteroVersion: result.zoteroVersion,
            lastSyncedAt: nowDate,
            updatedAt: nowDate,
          })
          .where(eq(references.id, reference.id));

        return {
          status: "ok" as const,
          referenceId: reference.id,
          zoteroKey: reference.zoteroKey,
          zoteroVersion: result.zoteroVersion,
          zoteroDeleted: true,
        };
      }),
  });
}

export const zoteroRouter = createZoteroRouter();
