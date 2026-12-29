import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import {
  normalizeSotaFields,
  sotaColumnKeySchema,
  type SotaFields,
} from "@/lib/sota/columns";
import {
  serializeConflictPayload,
  type LinkedPaperSummary,
  type ReferenceDeleteBlockedConflict,
  type SotaFieldConflict,
} from "@/lib/sota/conflict";
import { createTRPCRouter, protectedProcedure, webOnlyProcedure } from "@/server/api/trpc";
import { referenceMergeProcedures } from "@/server/api/routers/reference-merge";
import { writeAuditLog } from "@/server/audit";
import { decryptJson, decryptString, encryptJson, encryptString } from "@/server/crypto";
import { type db } from "@/server/db";
import { paperReferences, papers, references, researches, zoteroConnections } from "@/server/db/schema";
import { assertConnectionMatchesBinding } from "@/server/zotero/account-binding";
import {
  createZoteroClient,
  ZoteroApiError,
  ZoteroRateLimitError,
  ZoteroTimeoutError,
  type ZoteroClient,
} from "@/server/zotero/client";
import type { MappedZoteroReference } from "@/server/zotero/types";
import { isBibliographicZoteroItem, mapZoteroItemToReference } from "@/server/zotero/venue-map";

const AAD_REF_ABSTRACT = "references.abstract";
const AAD_REF_LOCAL_PDF = "references.localPdfPath";
const AAD_PAPER_REF_SOTA_FIELDS = "paperReferences.sotaFields";
const AAD_PAPER_REF_RELEVANCE_NOTES = "paperReferences.relevanceNotes";
const AAD_ZOTERO_API_KEY = "zoteroConnections.apiKey";

const DOI_PREFIX_PATTERN = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i;

const libraryFacets = ["all", "modified", "trashed", "local_only", "has_pdf", "unlinked"] as const;
const sotaFilters = ["all", "in_sota", "not_in_sota"] as const;
const readStatuses = ["unread", "reading", "read"] as const;
const verificationStatuses = ["unverified", "verified"] as const;

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ApiTokenAuth = { type: "api_token"; userId: string; tokenPrefix: string };
type AuthContext = { type: "web_session"; userId: string } | ApiTokenAuth;
type ReferenceRow = typeof references.$inferSelect;
type PaperRefRow = typeof paperReferences.$inferSelect;

const authorSchema = z.object({
  firstName: z.string().trim().optional(),
  lastName: z.string().trim().min(1),
  creatorType: z.string().trim().optional(),
});

const optionalNullableTextSchema = z
  .string()
  .transform((value) => (value.trim().length === 0 ? null : value))
  .nullable()
  .optional();

const optionalTrimmedNullableStringSchema = z
  .string()
  .transform((value) => {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .nullable()
  .optional();

const optionalNullableHttpUrlSchema = z
  .string()
  .transform((value) => {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (value) => {
      if (value === null) return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "URL must use http:// or https://." },
  )
  .nullable()
  .optional();

const expectedUpdatedAtSchema = z.union([
  z.number().int().nonnegative(),
  z.date().transform((date) => date.getTime()),
  z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: "Invalid expectedUpdatedAt timestamp.",
    })
    .transform((value) => Date.parse(value)),
]);

const listLibraryInputSchema = z.object({
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).default(0),
  search: z.string().trim().optional(),
  facet: z.enum(libraryFacets).default("all"),
});

const referenceIdInputSchema = z.object({
  id: z.string().min(1),
});

const upsertReferenceInputSchema = z.object({
  id: z.string().min(1).optional(),
  zoteroKey: optionalTrimmedNullableStringSchema,
  zoteroUrl: optionalNullableHttpUrlSchema,
  zoteroVersion: z.number().int().nonnegative().nullable().optional(),
  zoteroCollectionKeys: z.array(z.string().trim().min(1)).optional(),
  itemType: z.string().trim().min(1).max(64).optional(),
  title: z.string().trim().min(1).max(500).optional(),
  authors: z.array(authorSchema).optional(),
  year: z.number().int().min(1000).max(3000).nullable().optional(),
  venue: optionalTrimmedNullableStringSchema,
  volume: optionalTrimmedNullableStringSchema,
  issue: optionalTrimmedNullableStringSchema,
  pages: optionalTrimmedNullableStringSchema,
  doi: optionalTrimmedNullableStringSchema,
  url: optionalNullableHttpUrlSchema,
  abstract: optionalNullableTextSchema,
  tags: z.array(z.string().trim().min(1)).optional(),
  localPdfPath: optionalTrimmedNullableStringSchema,
});

const listForPaperInputSchema = z.object({
  paperId: z.string().min(1),
  sotaFilter: z.enum(sotaFilters).default("all"),
  readStatus: z.enum(readStatuses).optional(),
  verificationStatus: z.enum(verificationStatuses).optional(),
  citedSection: z.string().trim().min(1).optional(),
  search: z.string().trim().optional(),
});

const linkReferenceInputSchema = z.object({
  paperId: z.string().min(1),
  referenceId: z.string().min(1),
  inSotaTable: z.boolean().optional().default(false),
  readStatus: z.enum(readStatuses).optional().default("unread"),
  verificationStatus: z.enum(verificationStatuses).optional().default("unverified"),
  citedInSections: z.array(z.string().trim().min(1)).optional().default([]),
  relevanceNotes: z.string().optional().default(""),
});

const unlinkReferenceInputSchema = z.union([
  z.object({ id: z.string().min(1) }),
  z.object({ paperId: z.string().min(1), referenceId: z.string().min(1) }),
]);

const updatePaperRefInputSchema = z.object({
  id: z.string().min(1),
  inSotaTable: z.boolean().optional(),
  readStatus: z.enum(readStatuses).optional(),
  verificationStatus: z.enum(verificationStatuses).optional(),
  citedInSections: z.array(z.string().trim().min(1)).optional(),
  relevanceNotes: z.string().optional(),
});

const patchSotaFieldInputSchema = z.object({
  paperReferenceId: z.string().min(1),
  key: sotaColumnKeySchema,
  value: z.string(),
  expectedUpdatedAt: expectedUpdatedAtSchema,
  force: z.boolean().optional().default(false),
});

const reorderSotaInputSchema = z.object({
  paperId: z.string().min(1),
  orderedPaperRefIds: z.array(z.string().min(1)).min(1),
});

export function normalizeDoi(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().replace(DOI_PREFIX_PATTERN, "").trim().toLowerCase();
  return cleaned.length === 0 ? null : cleaned;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function nextUpdatedAt(previous: Date): Date {
  const now = Date.now();
  return new Date(now > previous.getTime() ? now : previous.getTime() + 1);
}

function buildReferenceSearchCondition(search: string | undefined): SQL | undefined {
  const trimmed = search?.trim();
  if (!trimmed) return undefined;
  const pattern = `%${escapeLikePattern(trimmed.toLowerCase())}%`;
  return sql`(
    LOWER("references"."title") LIKE ${pattern} ESCAPE '\\'
    OR LOWER(COALESCE("references"."doi", '')) LIKE ${pattern} ESCAPE '\\'
    OR LOWER(COALESCE("references"."venue", '')) LIKE ${pattern} ESCAPE '\\'
    OR EXISTS (
      SELECT 1 FROM json_each("references"."authors") AS a
      WHERE LOWER(
        TRIM(
          COALESCE(json_extract(a.value, '$.firstName'), '') || ' ' || COALESCE(json_extract(a.value, '$.lastName'), '')
        )
      ) LIKE ${pattern} ESCAPE '\\'
      OR LOWER(COALESCE(json_extract(a.value, '$.lastName'), '')) LIKE ${pattern} ESCAPE '\\'
    )
    OR EXISTS (
      SELECT 1 FROM json_each("references"."tags") AS t
      WHERE LOWER(CAST(t.value AS TEXT)) LIKE ${pattern} ESCAPE '\\'
    )
  )`;
}

function buildLibraryFacetCondition(facet: (typeof libraryFacets)[number]): SQL | undefined {
  switch (facet) {
    case "all":
      return undefined;
    case "modified":
      return isNotNull(references.locallyModifiedAt);
    case "trashed":
      return eq(references.zoteroDeleted, true);
    case "local_only":
      return isNull(references.zoteroKey);
    case "has_pdf":
      return isNotNull(references.localPdfPath);
    case "unlinked":
      return sql`NOT EXISTS (
        SELECT 1 FROM "paper_references"
        WHERE "paper_references"."reference_id" = "references"."id"
      )`;
  }
}

function decryptReferenceFull(row: ReferenceRow) {
  return {
    id: row.id,
    zoteroKey: row.zoteroKey,
    zoteroUrl: row.zoteroUrl,
    zoteroVersion: row.zoteroVersion,
    zoteroCollectionKeys: row.zoteroCollectionKeys,
    itemType: row.itemType,
    title: row.title,
    authors: row.authors,
    year: row.year,
    venue: row.venue,
    volume: row.volume,
    issue: row.issue,
    pages: row.pages,
    doi: row.doi,
    url: row.url,
    abstract: decryptString(row.abstract, AAD_REF_ABSTRACT),
    tags: row.tags,
    localPdfPath: decryptString(row.localPdfPath, AAD_REF_LOCAL_PDF),
    locallyModifiedAt: row.locallyModifiedAt,
    zoteroDeleted: row.zoteroDeleted,
    lastSyncedAt: row.lastSyncedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function decryptPaperRef(row: PaperRefRow) {
  return {
    id: row.id,
    paperId: row.paperId,
    referenceId: row.referenceId,
    inSotaTable: row.inSotaTable,
    sotaOrder: row.sotaOrder,
    sotaFields: normalizeSotaFields(decryptJson<unknown>(row.sotaFields, AAD_PAPER_REF_SOTA_FIELDS)),
    readStatus: row.readStatus,
    verificationStatus: row.verificationStatus,
    citedInSections: row.citedInSections,
    relevanceNotes: decryptString(row.relevanceNotes, AAD_PAPER_REF_RELEVANCE_NOTES),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function hasZoteroSyncedMetadataChange(
  existing: ReturnType<typeof decryptReferenceFull>,
  input: z.infer<typeof upsertReferenceInputSchema>,
  normalizedDoi: string | null | undefined,
): boolean {
  if (input.itemType !== undefined && input.itemType !== existing.itemType) return true;
  if (input.title !== undefined && input.title !== existing.title) return true;
  if (input.authors !== undefined && JSON.stringify(input.authors) !== JSON.stringify(existing.authors)) {
    return true;
  }
  if (input.year !== undefined && input.year !== existing.year) return true;
  if (input.venue !== undefined && input.venue !== existing.venue) return true;
  if (input.volume !== undefined && input.volume !== existing.volume) return true;
  if (input.issue !== undefined && input.issue !== existing.issue) return true;
  if (input.pages !== undefined && input.pages !== existing.pages) return true;
  if (normalizedDoi !== undefined && normalizedDoi !== existing.doi) return true;
  if (input.url !== undefined && input.url !== existing.url) return true;
  if (input.abstract !== undefined && input.abstract !== existing.abstract) return true;
  if (input.tags !== undefined && JSON.stringify(input.tags) !== JSON.stringify(existing.tags)) {
    return true;
  }
  return false;
}

async function queryLinkedPapers(
  executor: typeof db | DbTransaction,
  referenceId: string,
): Promise<LinkedPaperSummary[]> {
  return executor
    .select({
      paperId: papers.id,
      paperTitle: papers.title,
      researchId: researches.id,
      researchSlug: researches.slug,
    })
    .from(paperReferences)
    .innerJoin(papers, eq(paperReferences.paperId, papers.id))
    .innerJoin(researches, eq(papers.researchId, researches.id))
    .where(eq(paperReferences.referenceId, referenceId))
    .orderBy(asc(researches.slug), asc(papers.title), asc(papers.id));
}

async function nextPaperSotaOrder(tx: DbTransaction, paperId: string): Promise<number> {
  const [row] = await tx
    .select({ maxOrder: sql<number>`COALESCE(MAX(${paperReferences.sotaOrder}), 0)` })
    .from(paperReferences)
    .where(eq(paperReferences.paperId, paperId));
  return Number(row?.maxOrder ?? 0) + 1;
}

async function logAgentRefMutation(auth: AuthContext, targetId: string, tx?: DbTransaction) {
  if (auth.type !== "api_token") return;
  await writeAuditLog(
    {
      actorType: "api_token",
      action: "agent_mutation",
      userId: auth.userId,
      tokenPrefix: auth.tokenPrefix,
      target: { type: "reference", id: targetId },
    },
    tx,
  );
}

export type ReferenceRouterOptions = {
  zoteroClient?: ZoteroClient;
};

function mapZoteroHydrationError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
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

async function tryHydrateReferenceFromZotero(
  database: typeof db,
  userId: string,
  zoteroKey: string,
  getClient: () => ZoteroClient,
): Promise<MappedZoteroReference | null> {
  const [connection] = await database
    .select()
    .from(zoteroConnections)
    .where(eq(zoteroConnections.userId, userId))
    .limit(1);

  if (!connection) {
    return null;
  }

  await assertConnectionMatchesBinding(database, connection.zoteroUserId);
  const apiKey = decryptString(connection.apiKey, AAD_ZOTERO_API_KEY);
  const remoteItem = await getClient()
    .fetchItem(connection.zoteroUserId, apiKey, zoteroKey)
    .catch(mapZoteroHydrationError);

  if (!remoteItem) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Zotero item was not found." });
  }
  if (!isBibliographicZoteroItem(remoteItem.data.itemType)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Selected Zotero item is not a bibliographic reference.",
    });
  }

  return mapZoteroItemToReference(remoteItem);
}

export function createReferenceRouter(options: ReferenceRouterOptions = {}) {
  const getZoteroClient = () => options.zoteroClient ?? createZoteroClient();

  return createTRPCRouter({
  listLibrary: protectedProcedure.input(listLibraryInputSchema).query(async ({ ctx, input }) => {
    const searchCondition = buildReferenceSearchCondition(input.search);
    const facetCondition = buildLibraryFacetCondition(input.facet);
    const whereConditions = [searchCondition, facetCondition].filter((c): c is SQL => c !== undefined);
    const listWhere = whereConditions.length > 0 ? and(...whereConditions) : undefined;

    const [[countsRow], rows] = await ctx.db.batch([
      ctx.db
        .select({
          all: sql<number>`COUNT(*)`,
          modified: sql<number>`COALESCE(SUM(CASE WHEN ${references.locallyModifiedAt} IS NOT NULL THEN 1 ELSE 0 END), 0)`,
          trashed: sql<number>`COALESCE(SUM(CASE WHEN ${references.zoteroDeleted} = 1 THEN 1 ELSE 0 END), 0)`,
          local_only: sql<number>`COALESCE(SUM(CASE WHEN ${references.zoteroKey} IS NULL THEN 1 ELSE 0 END), 0)`,
          has_pdf: sql<number>`COALESCE(SUM(CASE WHEN ${references.localPdfPath} IS NOT NULL THEN 1 ELSE 0 END), 0)`,
          unlinked: sql<number>`COALESCE(SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM "paper_references" WHERE "paper_references"."reference_id" = "references"."id") THEN 1 ELSE 0 END), 0)`,
        })
        .from(references)
        .where(searchCondition),
      ctx.db
        .select({
          id: references.id,
          zoteroKey: references.zoteroKey,
          zoteroUrl: references.zoteroUrl,
          zoteroVersion: references.zoteroVersion,
          zoteroCollectionKeys: references.zoteroCollectionKeys,
          itemType: references.itemType,
          title: references.title,
          authors: references.authors,
          year: references.year,
          venue: references.venue,
          volume: references.volume,
          issue: references.issue,
          pages: references.pages,
          doi: references.doi,
          url: references.url,
          tags: references.tags,
          localPdfPath: references.localPdfPath,
          locallyModifiedAt: references.locallyModifiedAt,
          zoteroDeleted: references.zoteroDeleted,
          lastSyncedAt: references.lastSyncedAt,
          createdAt: references.createdAt,
          updatedAt: references.updatedAt,
          linkedPaperCount: sql<number>`(SELECT COUNT(*) FROM "paper_references" WHERE "paper_references"."reference_id" = "references"."id")`,
        })
        .from(references)
        .where(listWhere)
        .orderBy(desc(references.updatedAt), asc(references.id))
        .limit(input.limit)
        .offset(input.offset),
    ]);

    const facets = {
      all: Number(countsRow?.all ?? 0),
      modified: Number(countsRow?.modified ?? 0),
      trashed: Number(countsRow?.trashed ?? 0),
      local_only: Number(countsRow?.local_only ?? 0),
      has_pdf: Number(countsRow?.has_pdf ?? 0),
      unlinked: Number(countsRow?.unlinked ?? 0),
    };

    const items = rows.map((row) => ({
      ...row,
      localPdfPath: decryptString(row.localPdfPath, AAD_REF_LOCAL_PDF),
      linkedPaperCount: Number(row.linkedPaperCount),
    }));

    const total = facets[input.facet];
    return {
      items,
      total,
      limit: input.limit,
      offset: input.offset,
      hasMore: input.offset + items.length < total,
      facets,
    };
  }),

  get: protectedProcedure.input(referenceIdInputSchema).query(async ({ ctx, input }) => {
    const [row] = await ctx.db
      .select()
      .from(references)
      .where(eq(references.id, input.id))
      .limit(1);

    if (!row) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Reference not found." });
    }

    const linkedPapers = await queryLinkedPapers(ctx.db, row.id);
    return {
      ...decryptReferenceFull(row),
      linkedPapers,
    };
  }),

  upsert: protectedProcedure.input(upsertReferenceInputSchema).mutation(async ({ ctx, input }) => {
    const normalizedDoi = input.doi === undefined ? undefined : normalizeDoi(input.doi);
    let hydrated: MappedZoteroReference | null = null;

    if (!input.id && input.zoteroKey && !input.title) {
      const [existingByKey] = await ctx.db
        .select({ id: references.id })
        .from(references)
        .where(eq(references.zoteroKey, input.zoteroKey))
        .limit(1);

      if (!existingByKey) {
        hydrated = await tryHydrateReferenceFromZotero(
          ctx.db,
          ctx.auth.userId,
          input.zoteroKey,
          getZoteroClient,
        );
      }
    }

    return ctx.db.transaction(
      async (tx) => {
        let existing: ReferenceRow | undefined;
        if (input.id) {
          [existing] = await tx
            .select()
            .from(references)
            .where(eq(references.id, input.id))
            .limit(1);
          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Reference not found." });
          }
        } else if (input.zoteroKey) {
          [existing] = await tx
            .select()
            .from(references)
            .where(eq(references.zoteroKey, input.zoteroKey))
            .limit(1);
        }

        if (existing) {
          if (input.zoteroKey && input.zoteroKey !== existing.zoteroKey) {
            const [collision] = await tx
              .select({ id: references.id })
              .from(references)
              .where(eq(references.zoteroKey, input.zoteroKey))
              .limit(1);
            if (collision) {
              throw new TRPCError({
                code: "CONFLICT",
                message: "Another reference already uses this Zotero key.",
              });
            }
          }

          const existingDecrypted = decryptReferenceFull(existing);
          const now = nextUpdatedAt(existing.updatedAt);
          const updates: Partial<typeof references.$inferInsert> = {
            updatedAt: now,
          };

          if (input.zoteroKey !== undefined) updates.zoteroKey = input.zoteroKey;
          if (input.zoteroUrl !== undefined) updates.zoteroUrl = input.zoteroUrl;
          if (input.zoteroVersion !== undefined) updates.zoteroVersion = input.zoteroVersion;
          if (input.zoteroCollectionKeys !== undefined) {
            updates.zoteroCollectionKeys = input.zoteroCollectionKeys;
          }
          if (input.itemType !== undefined) updates.itemType = input.itemType;
          if (input.title !== undefined) updates.title = input.title;
          if (input.authors !== undefined) updates.authors = input.authors;
          if (input.year !== undefined) updates.year = input.year;
          if (input.venue !== undefined) updates.venue = input.venue;
          if (input.volume !== undefined) updates.volume = input.volume;
          if (input.issue !== undefined) updates.issue = input.issue;
          if (input.pages !== undefined) updates.pages = input.pages;
          if (normalizedDoi !== undefined) updates.doi = normalizedDoi;
          if (input.url !== undefined) updates.url = input.url;
          if (input.abstract !== undefined) {
            updates.abstract = encryptString(input.abstract, AAD_REF_ABSTRACT);
          }
          if (input.tags !== undefined) updates.tags = input.tags;
          if (input.localPdfPath !== undefined) {
            updates.localPdfPath = encryptString(input.localPdfPath, AAD_REF_LOCAL_PDF);
          }

          if (
            existing.zoteroKey !== null &&
            hasZoteroSyncedMetadataChange(existingDecrypted, input, normalizedDoi)
          ) {
            updates.locallyModifiedAt = now;
          }

          const [updated] = await tx
            .update(references)
            .set(updates)
            .where(eq(references.id, existing.id))
            .returning();

          if (!updated) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Reference not found." });
          }

          await logAgentRefMutation(ctx.auth, updated.id, tx);
          return decryptReferenceFull(updated);
        }

        const resolvedTitle = input.title ?? hydrated?.title;
        if (!resolvedTitle) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Title is required when creating a new reference.",
          });
        }

        const now = new Date();
        const [created] = await tx
          .insert(references)
          .values({
            zoteroKey: input.zoteroKey ?? hydrated?.zoteroKey ?? null,
            zoteroUrl: input.zoteroUrl !== undefined ? input.zoteroUrl : (hydrated?.zoteroUrl ?? null),
            zoteroVersion:
              input.zoteroVersion !== undefined ? input.zoteroVersion : (hydrated?.zoteroVersion ?? null),
            zoteroCollectionKeys: input.zoteroCollectionKeys ?? hydrated?.zoteroCollectionKeys ?? [],
            itemType: input.itemType ?? hydrated?.itemType ?? "journalArticle",
            title: resolvedTitle,
            authors: input.authors ?? hydrated?.authors ?? [],
            year: input.year !== undefined ? input.year : (hydrated?.year ?? null),
            venue: input.venue !== undefined ? input.venue : (hydrated?.venue ?? null),
            volume: input.volume !== undefined ? input.volume : (hydrated?.volume ?? null),
            issue: input.issue !== undefined ? input.issue : (hydrated?.issue ?? null),
            pages: input.pages !== undefined ? input.pages : (hydrated?.pages ?? null),
            doi: normalizedDoi !== undefined ? normalizedDoi : (hydrated?.doi ?? null),
            url: input.url !== undefined ? input.url : (hydrated?.url ?? null),
            abstract: encryptString(
              input.abstract !== undefined ? input.abstract : (hydrated?.abstract ?? null),
              AAD_REF_ABSTRACT,
            ),
            tags: input.tags ?? hydrated?.tags ?? [],
            localPdfPath: encryptString(input.localPdfPath ?? null, AAD_REF_LOCAL_PDF),
            zoteroDeleted: hydrated?.zoteroDeleted ?? false,
            lastSyncedAt: hydrated ? now : null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        if (!created) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Could not create reference.",
          });
        }

        await logAgentRefMutation(ctx.auth, created.id, tx);
        return decryptReferenceFull(created);
      },
      { behavior: "immediate" },
    );
  }),

  delete: webOnlyProcedure.input(referenceIdInputSchema).mutation(async ({ ctx, input }) => {
    return ctx.db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select({ id: references.id })
          .from(references)
          .where(eq(references.id, input.id))
          .limit(1);

        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Reference not found." });
        }

        const linkedPapers = await queryLinkedPapers(tx, existing.id);
        if (linkedPapers.length > 0) {
          const conflict: ReferenceDeleteBlockedConflict = {
            type: "reference_delete_blocked",
            referenceId: existing.id,
            linkedPapers,
          };
          throw new TRPCError({
            code: "CONFLICT",
            message: serializeConflictPayload(conflict),
            cause: conflict,
          });
        }

        await tx.delete(references).where(eq(references.id, existing.id));
        return { deleted: true, id: existing.id };
      },
      { behavior: "immediate" },
    );
  }),

  listForPaper: protectedProcedure.input(listForPaperInputSchema).query(async ({ ctx, input }) => {
    const conditions: SQL[] = [eq(paperReferences.paperId, input.paperId)];
    if (input.sotaFilter === "in_sota") {
      conditions.push(eq(paperReferences.inSotaTable, true));
    } else if (input.sotaFilter === "not_in_sota") {
      conditions.push(eq(paperReferences.inSotaTable, false));
    }
    if (input.readStatus) {
      conditions.push(eq(paperReferences.readStatus, input.readStatus));
    }
    if (input.verificationStatus) {
      conditions.push(eq(paperReferences.verificationStatus, input.verificationStatus));
    }
    if (input.citedSection) {
      conditions.push(
        sql`EXISTS (
          SELECT 1 FROM json_each("paper_references"."cited_in_sections") AS section
          WHERE section.value = ${input.citedSection}
        )`,
      );
    }
    const searchCondition = buildReferenceSearchCondition(input.search);
    if (searchCondition) {
      conditions.push(searchCondition);
    }

    const [[paper], rows] = await ctx.db.batch([
      ctx.db
        .select({ id: papers.id })
        .from(papers)
        .where(eq(papers.id, input.paperId))
        .limit(1),
      ctx.db
        .select({
          paperRef: paperReferences,
          reference: {
            id: references.id,
            zoteroKey: references.zoteroKey,
            zoteroUrl: references.zoteroUrl,
            zoteroVersion: references.zoteroVersion,
            zoteroCollectionKeys: references.zoteroCollectionKeys,
            itemType: references.itemType,
            title: references.title,
            authors: references.authors,
            year: references.year,
            venue: references.venue,
            volume: references.volume,
            issue: references.issue,
            pages: references.pages,
            doi: references.doi,
            url: references.url,
            tags: references.tags,
            localPdfPath: references.localPdfPath,
            locallyModifiedAt: references.locallyModifiedAt,
            zoteroDeleted: references.zoteroDeleted,
            lastSyncedAt: references.lastSyncedAt,
            createdAt: references.createdAt,
            updatedAt: references.updatedAt,
          },
        })
        .from(paperReferences)
        .innerJoin(references, eq(paperReferences.referenceId, references.id))
        .where(and(...conditions))
        .orderBy(asc(paperReferences.sotaOrder), asc(paperReferences.createdAt), asc(paperReferences.id)),
    ]);

    if (!paper) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
    }

    return rows.map(({ paperRef, reference }) => ({
      ...decryptPaperRef(paperRef),
      reference: {
        ...reference,
        localPdfPath: decryptString(reference.localPdfPath, AAD_REF_LOCAL_PDF),
      },
    }));
  }),

  link: protectedProcedure.input(linkReferenceInputSchema).mutation(async ({ ctx, input }) => {
    return ctx.db.transaction(
      async (tx) => {
        const [[paper], [reference]] = await Promise.all([
          tx.select({ id: papers.id }).from(papers).where(eq(papers.id, input.paperId)).limit(1),
          tx
            .select({ id: references.id })
            .from(references)
            .where(eq(references.id, input.referenceId))
            .limit(1),
        ]);

        if (!paper) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
        }
        if (!reference) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Reference not found." });
        }

        const [existing] = await tx
          .select()
          .from(paperReferences)
          .where(
            and(
              eq(paperReferences.paperId, input.paperId),
              eq(paperReferences.referenceId, input.referenceId),
            ),
          )
          .limit(1);

        if (existing) {
          return { ...decryptPaperRef(existing), created: false };
        }

        const sotaOrder = input.inSotaTable ? await nextPaperSotaOrder(tx, input.paperId) : 0;
        const now = new Date();
        const [created] = await tx
          .insert(paperReferences)
          .values({
            paperId: input.paperId,
            referenceId: input.referenceId,
            inSotaTable: input.inSotaTable,
            sotaOrder,
            sotaFields: null,
            readStatus: input.readStatus,
            verificationStatus: input.verificationStatus,
            citedInSections: input.citedInSections,
            relevanceNotes: encryptString(input.relevanceNotes, AAD_PAPER_REF_RELEVANCE_NOTES),
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        if (!created) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Could not link reference to paper.",
          });
        }

        await logAgentRefMutation(ctx.auth, created.referenceId, tx);
        return { ...decryptPaperRef(created), created: true };
      },
      { behavior: "immediate" },
    );
  }),

  unlink: protectedProcedure.input(unlinkReferenceInputSchema).mutation(async ({ ctx, input }) => {
    const condition =
      "id" in input
        ? eq(paperReferences.id, input.id)
        : and(
            eq(paperReferences.paperId, input.paperId),
            eq(paperReferences.referenceId, input.referenceId),
          );

    const [deleted] = await ctx.db
      .delete(paperReferences)
      .where(condition)
      .returning({
        id: paperReferences.id,
        paperId: paperReferences.paperId,
        referenceId: paperReferences.referenceId,
      });

    if (!deleted) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Paper reference link not found." });
    }

    await logAgentRefMutation(ctx.auth, deleted.referenceId);
    return {
      unlinked: true,
      id: deleted.id,
      paperId: deleted.paperId,
      referenceId: deleted.referenceId,
    };
  }),

  updatePaperRef: protectedProcedure
    .input(updatePaperRefInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select()
            .from(paperReferences)
            .where(eq(paperReferences.id, input.id))
            .limit(1);

          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Paper reference link not found." });
          }

          const updates: Partial<typeof paperReferences.$inferInsert> = {
            updatedAt: nextUpdatedAt(existing.updatedAt),
          };

          if (input.inSotaTable !== undefined) {
            updates.inSotaTable = input.inSotaTable;
            if (input.inSotaTable && existing.sotaOrder === 0) {
              updates.sotaOrder = await nextPaperSotaOrder(tx, existing.paperId);
            }
          }
          if (input.readStatus !== undefined) updates.readStatus = input.readStatus;
          if (input.verificationStatus !== undefined) {
            updates.verificationStatus = input.verificationStatus;
          }
          if (input.citedInSections !== undefined) {
            updates.citedInSections = input.citedInSections;
          }
          if (input.relevanceNotes !== undefined) {
            updates.relevanceNotes = encryptString(
              input.relevanceNotes,
              AAD_PAPER_REF_RELEVANCE_NOTES,
            );
          }

          const [updated] = await tx
            .update(paperReferences)
            .set(updates)
            .where(eq(paperReferences.id, existing.id))
            .returning();

          if (!updated) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Paper reference link not found." });
          }

          await logAgentRefMutation(ctx.auth, updated.referenceId, tx);
          return decryptPaperRef(updated);
        },
        { behavior: "immediate" },
      );
    }),

  patchSotaField: protectedProcedure
    .input(patchSotaFieldInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select({
              id: paperReferences.id,
              referenceId: paperReferences.referenceId,
              sotaFields: paperReferences.sotaFields,
              updatedAt: paperReferences.updatedAt,
            })
            .from(paperReferences)
            .where(eq(paperReferences.id, input.paperReferenceId))
            .limit(1);

          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Paper reference link not found." });
          }

          const currentFields: SotaFields = normalizeSotaFields(
            decryptJson<unknown>(existing.sotaFields, AAD_PAPER_REF_SOTA_FIELDS),
          );

          if (!input.force && existing.updatedAt.getTime() !== input.expectedUpdatedAt) {
            const conflict: SotaFieldConflict = {
              type: "sota_field_conflict",
              paperReferenceId: existing.id,
              columnKey: input.key,
              latestValue: currentFields[input.key] ?? "",
              latestSotaFields: currentFields,
              updatedAt: existing.updatedAt.toISOString(),
              updatedAtMs: existing.updatedAt.getTime(),
            };
            throw new TRPCError({
              code: "CONFLICT",
              message: serializeConflictPayload(conflict),
              cause: conflict,
            });
          }

          const nextFields: SotaFields = { ...currentFields, [input.key]: input.value };
          const updatedAt = nextUpdatedAt(existing.updatedAt);

          await tx
            .update(paperReferences)
            .set({
              sotaFields: encryptJson(nextFields, AAD_PAPER_REF_SOTA_FIELDS),
              updatedAt,
            })
            .where(eq(paperReferences.id, existing.id));

          await logAgentRefMutation(ctx.auth, existing.referenceId, tx);
          return {
            id: existing.id,
            key: input.key,
            value: input.value,
            sotaFields: nextFields,
            updatedAt,
          };
        },
        { behavior: "immediate" },
      );
    }),

  reorderSota: protectedProcedure
    .input(reorderSotaInputSchema)
    .mutation(async ({ ctx, input }) => {
      if (new Set(input.orderedPaperRefIds).size !== input.orderedPaperRefIds.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Duplicate paper reference IDs in SOTA reorder request.",
        });
      }

      const [paper] = await ctx.db
        .select({ id: papers.id })
        .from(papers)
        .where(eq(papers.id, input.paperId))
        .limit(1);

      if (!paper) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
      }

      const existingSotaRows = await ctx.db
        .select({ id: paperReferences.id })
        .from(paperReferences)
        .where(
          and(
            eq(paperReferences.paperId, input.paperId),
            eq(paperReferences.inSotaTable, true),
          ),
        )
        .orderBy(
          asc(paperReferences.sotaOrder),
          asc(paperReferences.createdAt),
          asc(paperReferences.id),
        );

      const validIds = new Set(existingSotaRows.map((row) => row.id));
      const allBelong = input.orderedPaperRefIds.every((id) => validIds.has(id));
      if (!allBelong || input.orderedPaperRefIds.length !== validIds.size) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Reorder list must match every SOTA row belonging to this paper.",
        });
      }

      const now = new Date();
      const updates = input.orderedPaperRefIds.map((id, index) =>
        ctx.db
          .update(paperReferences)
          .set({ sotaOrder: index + 1, updatedAt: now })
          .where(and(eq(paperReferences.id, id), eq(paperReferences.paperId, input.paperId))),
      );

      const [firstUpdate, ...restUpdates] = updates;
      if (firstUpdate) {
        await ctx.db.batch([firstUpdate, ...restUpdates]);
      }

      if (ctx.auth.type === "api_token") {
        await writeAuditLog({
          actorType: "api_token",
          action: "agent_mutation",
          userId: ctx.auth.userId,
          tokenPrefix: ctx.auth.tokenPrefix,
          target: { type: "paper", id: input.paperId },
        });
      }

      return {
        paperId: input.paperId,
        orderedPaperRefIds: input.orderedPaperRefIds,
      };
    }),

  previewMerge: referenceMergeProcedures.previewMerge,
  merge: referenceMergeProcedures.mergeReferences,
  });
}

export const referenceRouter = createReferenceRouter();
