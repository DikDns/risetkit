import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { decryptString, encryptString } from "@/server/crypto";
import type { db as rootDb } from "@/server/db";
import { paperReferences, references, zoteroSyncState } from "@/server/db/schema";
import type { ZoteroClient } from "@/server/zotero/client";
import type {
  MappedZoteroReference,
  SyncCheckpoint,
  SyncCollectionResult,
  ZoteroCollection,
} from "@/server/zotero/types";
import {
  dedupeStrings,
  isBibliographicZoteroItem,
  mapZoteroItemToReference,
  normalizeDoi,
} from "@/server/zotero/venue-map";

export const MAX_WEB_SUBCOLLECTIONS = 5;
export const DEFAULT_SYNC_BUDGET_MS = 45_000;
export const DEFAULT_SYNC_PAGE_SIZE = 50;
export const LIBRARY_SCOPE_KEY = "__library__";

const REFERENCE_ABSTRACT_AAD = "references.abstract";
const PAPER_REF_RELEVANCE_AAD = "paperReferences.relevanceNotes";

export class ZoteroSubcollectionCapError extends Error {
  readonly subcollectionCount: number;
  readonly cap: number;
  readonly cliFallback: string;

  constructor(subcollectionCount: number, cap = MAX_WEB_SUBCOLLECTIONS) {
    super(
      `Selected collection has ${subcollectionCount} subcollections, exceeding the web limit of ${cap}. Use "risetkit ref sync-zotero --recursive" for deeper collection trees.`,
    );
    this.name = "ZoteroSubcollectionCapError";
    this.subcollectionCount = subcollectionCount;
    this.cap = cap;
    this.cliFallback = "risetkit ref sync-zotero --recursive";
  }
}

export type SyncCollectionOptions = {
  db: typeof rootDb;
  client: ZoteroClient;
  userId: string;
  zoteroUserId: string;
  apiKey: string;
  collectionKey?: string | null;
  paperId?: string | null;
  autoLink?: boolean;
  includeSubcollections?: boolean;
  recursive?: boolean;
  force?: boolean;
  forceOverwrite?: boolean;
  checkpoint?: SyncCheckpoint | null;
  budgetMs?: number;
  pageSize?: number;
  now?: () => number;
};

type ExistingReferenceRow = typeof references.$inferSelect;

function collectDescendantKeys(rootKey: string, collections: ZoteroCollection[]): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const collection of collections) {
    const parent = collection.data.parentCollection;
    if (typeof parent === "string" && parent.length > 0) {
      const list = childrenByParent.get(parent) ?? [];
      list.push(collection.key);
      childrenByParent.set(parent, list);
    }
  }
  for (const children of childrenByParent.values()) {
    children.sort();
  }

  const descendants: string[] = [];
  const visited = new Set<string>([rootKey]);
  const queue: string[] = [rootKey];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = childrenByParent.get(current) ?? [];
    for (const child of children) {
      if (visited.has(child)) continue;
      visited.add(child);
      descendants.push(child);
      queue.push(child);
    }
  }
  return descendants;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function hasBibliographicDiff(existing: ExistingReferenceRow, incoming: MappedZoteroReference): boolean {
  const existingAbstract = decryptString(existing.abstract, REFERENCE_ABSTRACT_AAD);
  return (
    existing.zoteroVersion !== incoming.zoteroVersion ||
    existing.zoteroUrl !== incoming.zoteroUrl ||
    existing.zoteroDeleted !== incoming.zoteroDeleted ||
    existing.itemType !== incoming.itemType ||
    existing.title !== incoming.title ||
    existing.year !== incoming.year ||
    existing.venue !== incoming.venue ||
    existing.volume !== incoming.volume ||
    existing.issue !== incoming.issue ||
    existing.pages !== incoming.pages ||
    existing.doi !== incoming.doi ||
    existing.url !== incoming.url ||
    existingAbstract !== incoming.abstract ||
    !sameStringArray(existing.tags, incoming.tags) ||
    !sameStringArray(existing.zoteroCollectionKeys, incoming.zoteroCollectionKeys) ||
    JSON.stringify(existing.authors) !== JSON.stringify(incoming.authors)
  );
}

async function linkReferencesToPaper(
  db: typeof rootDb,
  paperId: string,
  referenceIds: readonly string[],
): Promise<number> {
  const uniqueIds = dedupeStrings(referenceIds);
  if (uniqueIds.length === 0) return 0;

  const existingLinks = await db
    .select({ referenceId: paperReferences.referenceId })
    .from(paperReferences)
    .where(and(eq(paperReferences.paperId, paperId), inArray(paperReferences.referenceId, uniqueIds)));

  const linkedSet = new Set(existingLinks.map((row) => row.referenceId));
  const missingIds = uniqueIds.filter((id) => !linkedSet.has(id));
  if (missingIds.length === 0) return 0;

  let insertedCount = 0;
  for (const referenceId of missingIds) {
    const inserted = await db
      .insert(paperReferences)
      .values({
        paperId,
        referenceId,
        relevanceNotes: encryptString("", PAPER_REF_RELEVANCE_AAD),
      })
      .onConflictDoNothing({ target: [paperReferences.paperId, paperReferences.referenceId] })
      .returning({ id: paperReferences.id });
    insertedCount += inserted.length;
  }
  return insertedCount;
}

async function autoLinkCachedScopeMembers(
  db: typeof rootDb,
  paperId: string,
  scopeKey: string,
): Promise<number> {
  const rows =
    scopeKey === LIBRARY_SCOPE_KEY
      ? await db
          .select({ id: references.id })
          .from(references)
          .where(and(sql`${references.zoteroKey} IS NOT NULL`, eq(references.zoteroDeleted, false)))
      : await db
          .select({ id: references.id, zoteroCollectionKeys: references.zoteroCollectionKeys })
          .from(references)
          .where(and(sql`${references.zoteroKey} IS NOT NULL`, eq(references.zoteroDeleted, false)));

  const matchingIds =
    scopeKey === LIBRARY_SCOPE_KEY
      ? rows.map((row) => row.id)
      : (rows as Array<{ id: string; zoteroCollectionKeys: string[] }>)
          .filter((row) => row.zoteroCollectionKeys.includes(scopeKey))
          .map((row) => row.id);

  return linkReferencesToPaper(db, paperId, matchingIds);
}

type UpsertBatchCounters = {
  added: number;
  updated: number;
  skippedLocallyModified: string[];
  touchedReferenceIds: string[];
};

export async function upsertZoteroReferenceBatch(
  db: typeof rootDb,
  items: readonly MappedZoteroReference[],
  options: { forceOverwrite: boolean; nowDate: Date },
): Promise<UpsertBatchCounters> {
  const counters: UpsertBatchCounters = {
    added: 0,
    updated: 0,
    skippedLocallyModified: [],
    touchedReferenceIds: [],
  };
  if (items.length === 0) return counters;

  const keys = dedupeStrings(items.map((item) => item.zoteroKey));
  const dois = dedupeStrings(items.map((item) => item.doi).filter((doi): doi is string => doi !== null));

  const existingByKeyRows =
    keys.length > 0
      ? await db.select().from(references).where(inArray(references.zoteroKey, keys))
      : [];
  const existingByKey = new Map<string, ExistingReferenceRow>(
    existingByKeyRows.map((row) => [row.zoteroKey!, row]),
  );

  const localOnlyRows =
    dois.length > 0
      ? await db
          .select()
          .from(references)
          .where(and(isNull(references.zoteroKey), sql`${references.doi} IS NOT NULL`))
      : [];
  const localOnlyByDoi = new Map<string, ExistingReferenceRow>();
  for (const row of localOnlyRows) {
    const normalized = normalizeDoi(row.doi);
    if (normalized && !localOnlyByDoi.has(normalized)) {
      localOnlyByDoi.set(normalized, row);
    }
  }

  for (const mapped of items) {
    const existingByZoteroKey = existingByKey.get(mapped.zoteroKey);
    const matchedLocal = !existingByZoteroKey && mapped.doi ? localOnlyByDoi.get(mapped.doi) : undefined;
    const target = existingByZoteroKey ?? matchedLocal;

    if (target) {
      const isLocallyModified = target.locallyModifiedAt !== null;
      const isDoiAdoption = Boolean(matchedLocal);

      if (isLocallyModified && !options.forceOverwrite) {
        counters.skippedLocallyModified.push(target.id);
        const collectionChanged = !sameStringArray(target.zoteroCollectionKeys, mapped.zoteroCollectionKeys);
        const deletedChanged = target.zoteroDeleted !== mapped.zoteroDeleted;
        const needsIdentityAttach = isDoiAdoption || target.zoteroUrl !== mapped.zoteroUrl;

        if (collectionChanged || deletedChanged || needsIdentityAttach) {
          await db
            .update(references)
            .set({
              zoteroKey: mapped.zoteroKey,
              zoteroUrl: mapped.zoteroUrl ?? target.zoteroUrl,
              zoteroVersion: isDoiAdoption ? mapped.zoteroVersion : target.zoteroVersion,
              zoteroCollectionKeys: mapped.zoteroCollectionKeys,
              zoteroDeleted: mapped.zoteroDeleted,
              lastSyncedAt: options.nowDate,
              updatedAt: options.nowDate,
            })
            .where(eq(references.id, target.id));
          if (isDoiAdoption) {
            counters.updated += 1;
            if (mapped.doi) localOnlyByDoi.delete(mapped.doi);
          }
        }
        counters.touchedReferenceIds.push(target.id);
        continue;
      }

      const changed =
        isDoiAdoption ||
        (isLocallyModified && options.forceOverwrite) ||
        hasBibliographicDiff(target, mapped);

      if (changed) {
        const encryptedAbstract =
          mapped.abstract !== null ? encryptString(mapped.abstract, REFERENCE_ABSTRACT_AAD) : null;
        await db
          .update(references)
          .set({
            zoteroKey: mapped.zoteroKey,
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
            locallyModifiedAt: null,
            zoteroDeleted: mapped.zoteroDeleted,
            lastSyncedAt: options.nowDate,
            updatedAt: options.nowDate,
          })
          .where(eq(references.id, target.id));
        counters.updated += 1;
        if (isDoiAdoption && mapped.doi) {
          localOnlyByDoi.delete(mapped.doi);
        }
      }
      counters.touchedReferenceIds.push(target.id);
      continue;
    }

    const encryptedAbstract =
      mapped.abstract !== null ? encryptString(mapped.abstract, REFERENCE_ABSTRACT_AAD) : null;
    const [inserted] = await db
      .insert(references)
      .values({
        zoteroKey: mapped.zoteroKey,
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
        locallyModifiedAt: null,
        zoteroDeleted: mapped.zoteroDeleted,
        lastSyncedAt: options.nowDate,
      })
      .returning({ id: references.id });

    if (inserted) {
      counters.added += 1;
      counters.touchedReferenceIds.push(inserted.id);
      existingByKey.set(mapped.zoteroKey, {
        ...(mapped as unknown as ExistingReferenceRow),
        id: inserted.id,
        abstract: encryptedAbstract,
        localPdfPath: null,
        locallyModifiedAt: null,
        lastSyncedAt: options.nowDate,
        createdAt: options.nowDate,
        updatedAt: options.nowDate,
      });
    }
  }

  return counters;
}

async function reconcileScopeMembership(
  db: typeof rootDb,
  scopeKey: string,
  activeVersions: Record<string, number>,
  nowDate: Date,
): Promise<void> {
  const activeKeys = new Set(Object.keys(activeVersions));
  const cachedZoteroRefs = await db
    .select({
      id: references.id,
      zoteroKey: references.zoteroKey,
      zoteroCollectionKeys: references.zoteroCollectionKeys,
      zoteroDeleted: references.zoteroDeleted,
    })
    .from(references)
    .where(sql`${references.zoteroKey} IS NOT NULL`);

  for (const row of cachedZoteroRefs) {
    const key = row.zoteroKey!;
    const isActiveInScope = activeKeys.has(key);

    if (scopeKey === LIBRARY_SCOPE_KEY) {
      if (isActiveInScope && row.zoteroDeleted) {
        await db
          .update(references)
          .set({ zoteroDeleted: false, lastSyncedAt: nowDate, updatedAt: nowDate })
          .where(eq(references.id, row.id));
      }
      continue;
    }

    const hasScope = row.zoteroCollectionKeys.includes(scopeKey);
    if (hasScope && !isActiveInScope) {
      const nextCollections = row.zoteroCollectionKeys.filter((entry) => entry !== scopeKey);
      await db
        .update(references)
        .set({ zoteroCollectionKeys: nextCollections, lastSyncedAt: nowDate, updatedAt: nowDate })
        .where(eq(references.id, row.id));
    } else if (isActiveInScope && (!hasScope || row.zoteroDeleted)) {
      const nextCollections = hasScope
        ? row.zoteroCollectionKeys
        : dedupeStrings([...row.zoteroCollectionKeys, scopeKey]);
      await db
        .update(references)
        .set({
          zoteroCollectionKeys: nextCollections,
          zoteroDeleted: false,
          lastSyncedAt: nowDate,
          updatedAt: nowDate,
        })
        .where(eq(references.id, row.id));
    }
  }
}

async function markKeysDeleted(
  db: typeof rootDb,
  deletedKeys: readonly string[],
  activeKeysSeen: ReadonlySet<string>,
  nowDate: Date,
): Promise<number> {
  const keysToMark = dedupeStrings(deletedKeys).filter((key) => !activeKeysSeen.has(key));
  if (keysToMark.length === 0) return 0;

  const existing = await db
    .select({ id: references.id, zoteroDeleted: references.zoteroDeleted })
    .from(references)
    .where(inArray(references.zoteroKey, keysToMark));

  let marked = 0;
  for (const row of existing) {
    if (row.zoteroDeleted) continue;
    await db
      .update(references)
      .set({ zoteroDeleted: true, lastSyncedAt: nowDate, updatedAt: nowDate })
      .where(eq(references.id, row.id));
    marked += 1;
  }
  return marked;
}

async function commitScopeCursor(
  db: typeof rootDb,
  userId: string,
  scopeKey: string,
  libraryVersion: number,
  nowDate: Date,
): Promise<void> {
  await db
    .insert(zoteroSyncState)
    .values({
      userId,
      scopeKey,
      lastLibraryVersion: libraryVersion,
      lastSyncedAt: nowDate,
    })
    .onConflictDoUpdate({
      target: [zoteroSyncState.userId, zoteroSyncState.scopeKey],
      set: {
        lastLibraryVersion: libraryVersion,
        lastSyncedAt: nowDate,
      },
    });
}

export async function syncZoteroCollection(options: SyncCollectionOptions): Promise<SyncCollectionResult> {
  const {
    db,
    client,
    userId,
    zoteroUserId,
    apiKey,
    collectionKey,
    paperId,
    autoLink = true,
    includeSubcollections = false,
    recursive = false,
    force = false,
    forceOverwrite,
    checkpoint = null,
    budgetMs = DEFAULT_SYNC_BUDGET_MS,
    pageSize = DEFAULT_SYNC_PAGE_SIZE,
    now = () => Date.now(),
  } = options;

  const startedAt = now();
  const shouldIgnoreCursor = force || forceOverwrite === true;
  const shouldOverwriteLocal = forceOverwrite ?? force;

  const rootScope = collectionKey?.trim() ? collectionKey.trim() : LIBRARY_SCOPE_KEY;
  let scopes: string[] = [rootScope];

  if (rootScope !== LIBRARY_SCOPE_KEY && includeSubcollections) {
    const allCollections = await client.listCollections(zoteroUserId, apiKey);
    const descendants = collectDescendantKeys(rootScope, allCollections);
    if (!recursive && descendants.length > MAX_WEB_SUBCOLLECTIONS) {
      throw new ZoteroSubcollectionCapError(descendants.length, MAX_WEB_SUBCOLLECTIONS);
    }
    scopes = [rootScope, ...descendants];
  }

  let added = 0;
  let updated = 0;
  let linked = 0;
  let markedDeleted = 0;
  let highestVersion: number | null = null;
  const skippedSet = new Set<string>();
  const scopesSynced: string[] = [];
  const activeKeysSeen = new Set<string>();

  const resumeScopeIndex = checkpoint?.nextScopeIndex ?? 0;
  const resumeStart = checkpoint?.nextStart ?? 0;
  let processed = checkpoint?.processed ?? 0;

  let minPreviousCursor: number | null = null;

  const buildResult = (
    status: SyncCollectionResult["status"],
    nextCheckpoint: SyncCheckpoint | null,
    retryAfterSeconds: number | null = null,
  ): SyncCollectionResult => ({
    status,
    added,
    updated,
    linked,
    skippedLocallyModified: Array.from(skippedSet),
    markedDeleted,
    collectionVersion: highestVersion,
    retryAfterSeconds,
    checkpoint: nextCheckpoint,
    scopesSynced,
  });

  for (let scopeIndex = resumeScopeIndex; scopeIndex < scopes.length; scopeIndex++) {
    const scopeKey = scopes[scopeIndex]!;
    const [cursorRow] = await db
      .select()
      .from(zoteroSyncState)
      .where(and(eq(zoteroSyncState.userId, userId), eq(zoteroSyncState.scopeKey, scopeKey)))
      .limit(1);

    const previousVersion = cursorRow?.lastLibraryVersion ?? 0;
    if (previousVersion > 0) {
      minPreviousCursor =
        minPreviousCursor === null ? previousVersion : Math.min(minPreviousCursor, previousVersion);
    }

    const sinceVersion = !shouldIgnoreCursor && previousVersion > 0 ? previousVersion : undefined;
    let start = scopeIndex === resumeScopeIndex ? resumeStart : 0;
    let scopeVersion = previousVersion;
    let scopeNotModified = false;

    while (true) {
      if (now() - startedAt >= budgetMs) {
        return buildResult("partial", { nextScopeIndex: scopeIndex, nextStart: start, processed });
      }

      const pageResponse = await client.fetchCollectionItems(zoteroUserId, apiKey, {
        collectionKey: scopeKey,
        sinceVersion,
        start,
        limit: pageSize,
      });

      if (pageResponse.status === "rate_limited") {
        return buildResult(
          "rate_limited",
          { nextScopeIndex: scopeIndex, nextStart: start, processed },
          pageResponse.retryAfterSeconds,
        );
      }
      if (pageResponse.status === "timeout") {
        return buildResult("timeout", { nextScopeIndex: scopeIndex, nextStart: start, processed });
      }
      if (pageResponse.status === "not_modified") {
        scopeNotModified = true;
        scopeVersion = Math.max(scopeVersion, pageResponse.lastModifiedVersion);
        highestVersion =
          highestVersion === null ? scopeVersion : Math.max(highestVersion, scopeVersion);
        break;
      }

      const nowDate = new Date(now());
      const mappedItems = pageResponse.items
        .filter((item) => isBibliographicZoteroItem(item.data.itemType))
        .map((item) => {
          const mapped = mapZoteroItemToReference(item);
          if (scopeKey !== LIBRARY_SCOPE_KEY && !mapped.zoteroCollectionKeys.includes(scopeKey)) {
            return {
              ...mapped,
              zoteroCollectionKeys: dedupeStrings([...mapped.zoteroCollectionKeys, scopeKey]),
            };
          }
          return mapped;
        });
      for (const item of mappedItems) {
        if (!item.zoteroDeleted) activeKeysSeen.add(item.zoteroKey);
      }

      const batchStats = await upsertZoteroReferenceBatch(db, mappedItems, {
        forceOverwrite: shouldOverwriteLocal,
        nowDate,
      });

      added += batchStats.added;
      updated += batchStats.updated;
      for (const skippedId of batchStats.skippedLocallyModified) {
        skippedSet.add(skippedId);
      }

      if (paperId && autoLink && batchStats.touchedReferenceIds.length > 0) {
        linked += await linkReferencesToPaper(db, paperId, batchStats.touchedReferenceIds);
      }

      start += pageResponse.items.length;
      processed += pageResponse.items.length;
      scopeVersion = Math.max(scopeVersion, pageResponse.lastModifiedVersion);
      highestVersion = highestVersion === null ? scopeVersion : Math.max(highestVersion, scopeVersion);

      const hasMorePages = pageResponse.items.length > 0 && start < pageResponse.totalResults;
      if (pageResponse.backoffSeconds && pageResponse.backoffSeconds > 0 && hasMorePages) {
        return buildResult(
          "rate_limited",
          { nextScopeIndex: scopeIndex, nextStart: start, processed },
          pageResponse.backoffSeconds,
        );
      }
      if (!hasMorePages) {
        break;
      }
    }

    if (!scopeNotModified) {
      if (now() - startedAt >= budgetMs) {
        return buildResult("partial", { nextScopeIndex: scopeIndex, nextStart: start, processed });
      }
      const versionsResponse = await client.fetchVersions(zoteroUserId, apiKey, scopeKey);
      if (versionsResponse.status === "rate_limited") {
        return buildResult(
          "rate_limited",
          { nextScopeIndex: scopeIndex, nextStart: start, processed },
          versionsResponse.retryAfterSeconds,
        );
      }
      if (versionsResponse.status === "timeout") {
        return buildResult("timeout", { nextScopeIndex: scopeIndex, nextStart: start, processed });
      }

      for (const activeKey of Object.keys(versionsResponse.versions)) {
        activeKeysSeen.add(activeKey);
      }
      scopeVersion = Math.max(scopeVersion, versionsResponse.lastModifiedVersion);
      highestVersion = highestVersion === null ? scopeVersion : Math.max(highestVersion, scopeVersion);

      await reconcileScopeMembership(db, scopeKey, versionsResponse.versions, new Date(now()));
      await commitScopeCursor(db, userId, scopeKey, scopeVersion, new Date(now()));
    }

    if (paperId && autoLink) {
      linked += await autoLinkCachedScopeMembers(db, paperId, scopeKey);
    }

    scopesSynced.push(scopeKey);
  }

  // Reconcile /items/trash and /deleted once after scope syncing completes.
  if (now() - startedAt >= budgetMs) {
    return buildResult("partial", { nextScopeIndex: scopes.length, nextStart: 0, processed });
  }

  const trashSince = !shouldIgnoreCursor && minPreviousCursor ? minPreviousCursor : undefined;
  const trashResponse = await client.fetchTrash(zoteroUserId, apiKey, {
    sinceVersion: trashSince,
    start: 0,
    limit: pageSize,
  });
  if (trashResponse.status === "rate_limited") {
    return buildResult(
      "rate_limited",
      { nextScopeIndex: scopes.length, nextStart: 0, processed },
      trashResponse.retryAfterSeconds,
    );
  }
  if (trashResponse.status === "timeout") {
    return buildResult("timeout", { nextScopeIndex: scopes.length, nextStart: 0, processed });
  }
  if (trashResponse.status === "ok" && trashResponse.items.length > 0) {
    const trashedKeys = trashResponse.items.map((item) => item.key);
    markedDeleted += await markKeysDeleted(db, trashedKeys, activeKeysSeen, new Date(now()));
  }

  if (minPreviousCursor && minPreviousCursor > 0) {
    const deletedResponse = await client.fetchDeleted(zoteroUserId, apiKey, minPreviousCursor);
    if (deletedResponse.status === "rate_limited") {
      return buildResult(
        "rate_limited",
        { nextScopeIndex: scopes.length, nextStart: 0, processed },
        deletedResponse.retryAfterSeconds,
      );
    }
    if (deletedResponse.status === "timeout") {
      return buildResult("timeout", { nextScopeIndex: scopes.length, nextStart: 0, processed });
    }
    const deletedItemKeys = deletedResponse.deleted.items ?? [];
    if (deletedItemKeys.length > 0) {
      markedDeleted += await markKeysDeleted(db, deletedItemKeys, activeKeysSeen, new Date(now()));
    }
  }

  return buildResult("completed", null);
}
