import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { buildContextBundle } from "@/lib/export/contextBundle";
import {
  ARTIFACT_TYPES,
  artifactInputSchema,
  filterArtifactsByType,
  normalizeOptionalString,
  parseArtifacts,
  removeArtifactFromList,
  upsertArtifactInList,
  type Artifact,
} from "@/lib/research/artifacts";
import { createTRPCRouter, protectedProcedure, webOnlyProcedure } from "@/server/api/trpc";
import { writeAuditLog } from "@/server/audit";
import { decryptJson, decryptString, encryptJson, encryptString } from "@/server/crypto";
import { db } from "@/server/db";
import {
  advisingActionItems,
  advisingNotes,
  paperReferences,
  papers,
  researches,
} from "@/server/db/schema";
import { hashClientIp } from "@/server/rate-limit";

const RESEARCH_STATUSES = ["active", "deferred", "completed", "archived"] as const;
type ResearchStatus = (typeof RESEARCH_STATUSES)[number];

const AAD = {
  abstract: "researches.abstract",
  sourceDocUrl: "researches.sourceDocUrl",
  workspacePath: "researches.workspacePath",
  repoPath: "researches.repoPath",
  artifacts: "researches.artifacts",
  advisingDecisions: "advisingNotes.decisions",
  advisingActionTitle: "advisingActionItems.title",
} as const;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ABSTRACT_EXCERPT_MAX_LENGTH = 200;
const TITLE_MAX_LENGTH = 200;
const ABSTRACT_MAX_LENGTH = 50_000;
const PATH_MAX_LENGTH = 1024;
const URL_MAX_LENGTH = 2048;
const COLLECTION_KEY_MAX_LENGTH = 64;
const COLLECTION_NAME_MAX_LENGTH = 200;

type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type ResearchRow = typeof researches.$inferSelect;

export const researchStatusSchema = z.enum(RESEARCH_STATUSES);

export const researchSlugSchema = z
  .string()
  .trim()
  .min(1, "Slug is required.")
  .max(80, "Slug must be at most 80 characters.")
  .regex(SLUG_PATTERN, "Slug must be lowercase kebab-case.");

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function createOptionalTextSchema(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => normalizeOptionalString(value));
}

function updateOptionalTextSchema(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? undefined : normalizeOptionalString(value)));
}

function createOptionalHttpUrlSchema() {
  return createOptionalTextSchema(URL_MAX_LENGTH).refine(
    (value) => value === null || isValidHttpUrl(value),
    "Must be a valid http or https URL.",
  );
}

function updateOptionalHttpUrlSchema() {
  return updateOptionalTextSchema(URL_MAX_LENGTH).refine(
    (value) => value === undefined || value === null || isValidHttpUrl(value),
    "Must be a valid http or https URL.",
  );
}

function normalizeKeywords(keywords: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of keywords) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(trimmed);
  }
  return normalized;
}

const keywordsSchema = z
  .array(z.string().trim().max(80))
  .max(50)
  .transform(normalizeKeywords);

const listResearchInputSchema = z
  .object({
    status: z.enum([...RESEARCH_STATUSES, "all"]).default("all"),
    search: z.string().trim().max(200).optional(),
  })
  .default({ status: "all" });

const createResearchInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(TITLE_MAX_LENGTH),
  slug: researchSlugSchema,
  abstract: z.string().max(ABSTRACT_MAX_LENGTH).default(""),
  keywords: keywordsSchema.default([]),
  status: researchStatusSchema.default("active"),
  isPrimaryFocus: z.boolean().default(false),
  sourceDocUrl: createOptionalHttpUrlSchema(),
  workspacePath: createOptionalTextSchema(PATH_MAX_LENGTH),
  repoPath: createOptionalTextSchema(PATH_MAX_LENGTH),
  zoteroCollectionKey: createOptionalTextSchema(COLLECTION_KEY_MAX_LENGTH),
  zoteroCollectionName: createOptionalTextSchema(COLLECTION_NAME_MAX_LENGTH),
});

const updateResearchInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1, "Title is required.").max(TITLE_MAX_LENGTH).optional(),
  slug: researchSlugSchema.optional(),
  abstract: z.string().max(ABSTRACT_MAX_LENGTH).optional(),
  keywords: keywordsSchema.optional(),
  status: researchStatusSchema.optional(),
  isPrimaryFocus: z.boolean().optional(),
  sourceDocUrl: updateOptionalHttpUrlSchema(),
  workspacePath: updateOptionalTextSchema(PATH_MAX_LENGTH),
  repoPath: updateOptionalTextSchema(PATH_MAX_LENGTH),
  zoteroCollectionKey: updateOptionalTextSchema(COLLECTION_KEY_MAX_LENGTH),
  zoteroCollectionName: updateOptionalTextSchema(COLLECTION_NAME_MAX_LENGTH),
});

const setPrimaryFocusInputSchema = z.object({
  id: z.string().min(1),
  isPrimaryFocus: z.boolean().default(true),
});

const deleteResearchInputSchema = z.object({
  id: z.string().min(1),
  confirmSlug: researchSlugSchema,
});

const listArtifactsInputSchema = z.object({
  researchId: z.string().min(1),
  type: z.enum([...ARTIFACT_TYPES, "all"]).default("all"),
});

const upsertArtifactInputSchema = z.object({
  researchId: z.string().min(1),
  artifact: artifactInputSchema,
});

const deleteArtifactInputSchema = z.object({
  researchId: z.string().min(1),
  artifactId: z.string().min(1),
});

const getContextBundleInputSchema = z
  .object({
    slug: researchSlugSchema.optional(),
    researchId: z.string().min(1).optional(),
  })
  .optional();

function buildAbstractExcerpt(abstract: string): string {
  const collapsed = abstract.replace(/\s+/g, " ").trim();
  if (collapsed.length <= ABSTRACT_EXCERPT_MAX_LENGTH) return collapsed;
  return `${collapsed.slice(0, ABSTRACT_EXCERPT_MAX_LENGTH - 1).trimEnd()}…`;
}

function decryptResearchArtifacts(encrypted: string | null): Artifact[] {
  return parseArtifacts(decryptJson<unknown>(encrypted, AAD.artifacts));
}

function decryptResearchRow(row: ResearchRow) {
  const abstract = decryptString(row.abstract, AAD.abstract);
  const artifacts = decryptResearchArtifacts(row.artifacts);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    abstract,
    abstractExcerpt: buildAbstractExcerpt(abstract),
    keywords: row.keywords,
    status: row.status,
    isPrimaryFocus: row.isPrimaryFocus,
    sourceDocUrl: decryptString(row.sourceDocUrl, AAD.sourceDocUrl),
    workspacePath: decryptString(row.workspacePath, AAD.workspacePath),
    repoPath: decryptString(row.repoPath, AAD.repoPath),
    zoteroCollectionKey: row.zoteroCollectionKey,
    zoteroCollectionName: row.zoteroCollectionName,
    artifacts,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function matchesSearch(row: ResearchRow, search: string | undefined): boolean {
  if (!search) return true;
  const query = search.toLowerCase();
  if (row.title.toLowerCase().includes(query) || row.slug.toLowerCase().includes(query)) {
    return true;
  }
  return row.keywords.some((keyword) => keyword.toLowerCase().includes(query));
}

async function loadCountsByResearch(executor: DbExecutor, researchIds: readonly string[]) {
  const paperCounts = new Map<string, number>();
  const openActionCounts = new Map<string, number>();
  if (researchIds.length === 0) {
    return { paperCounts, openActionCounts };
  }

  const [paperRows, actionRows] = await Promise.all([
    executor
      .select({
        researchId: papers.researchId,
        count: sql<number>`CAST(COUNT(*) AS INTEGER)`,
      })
      .from(papers)
      .where(inArray(papers.researchId, [...researchIds]))
      .groupBy(papers.researchId),
    executor
      .select({
        researchId: advisingActionItems.researchId,
        count: sql<number>`CAST(COUNT(*) AS INTEGER)`,
      })
      .from(advisingActionItems)
      .where(
        and(
          inArray(advisingActionItems.researchId, [...researchIds]),
          ne(advisingActionItems.status, "done"),
        ),
      )
      .groupBy(advisingActionItems.researchId),
  ]);

  for (const row of paperRows) paperCounts.set(row.researchId, row.count);
  for (const row of actionRows) openActionCounts.set(row.researchId, row.count);
  return { paperCounts, openActionCounts };
}

function buildStatusCounts(rows: readonly ResearchRow[]): Record<ResearchStatus | "all", number> {
  const counts: Record<ResearchStatus | "all", number> = {
    active: 0,
    deferred: 0,
    completed: 0,
    archived: 0,
    all: rows.length,
  };
  for (const row of rows) {
    counts[row.status] += 1;
  }
  return counts;
}

async function assertSlugAvailable(
  executor: DbExecutor,
  slug: string,
  excludeId?: string,
) {
  const condition = excludeId
    ? and(eq(researches.slug, slug), ne(researches.id, excludeId))
    : eq(researches.slug, slug);
  const [existing] = await executor
    .select({ id: researches.id })
    .from(researches)
    .where(condition)
    .limit(1);
  if (existing) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "A research project with this slug already exists.",
    });
  }
}

async function logAgentResearchMutation(
  auth: { type: "web_session" | "api_token"; userId: string; tokenPrefix?: string },
  headers: Headers,
  researchId: string,
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
) {
  if (auth.type !== "api_token") return;
  await writeAuditLog(
    {
      actorType: "api_token",
      action: "agent_mutation",
      userId: auth.userId,
      tokenPrefix: auth.tokenPrefix,
      ipHash: hashClientIp(headers),
      target: { type: "research", id: researchId },
    },
    tx,
  );
}

function resolveUpdatedFocusState(
  existing: ResearchRow,
  input: z.output<typeof updateResearchInputSchema>,
): { status: ResearchStatus; isPrimaryFocus: boolean } {
  if (input.isPrimaryFocus === true && input.status !== undefined && input.status !== "active") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Only an active research project can be set as Primary Focus.",
    });
  }

  if (input.isPrimaryFocus === true) {
    return { status: "active", isPrimaryFocus: true };
  }

  const nextStatus = input.status ?? existing.status;
  if (nextStatus !== "active") {
    return { status: nextStatus, isPrimaryFocus: false };
  }

  return {
    status: nextStatus,
    isPrimaryFocus: input.isPrimaryFocus ?? existing.isPrimaryFocus,
  };
}

async function resolveContextTargetResearch(
  executor: DbExecutor,
  input: z.output<typeof getContextBundleInputSchema>,
): Promise<ResearchRow> {
  if (input?.researchId) {
    const [row] = await executor
      .select()
      .from(researches)
      .where(eq(researches.id, input.researchId))
      .limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
    return row;
  }

  if (input?.slug) {
    const [row] = await executor
      .select()
      .from(researches)
      .where(eq(researches.slug, input.slug))
      .limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
    return row;
  }

  const [primary] = await executor
    .select()
    .from(researches)
    .where(eq(researches.isPrimaryFocus, true))
    .limit(1);
  if (!primary) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "No primary focus research project is set.",
    });
  }
  return primary;
}

async function loadBundlePapers(executor: DbExecutor, researchId: string) {
  const rows = await executor
    .select({
      id: papers.id,
      title: papers.title,
      type: papers.type,
      status: papers.status,
      refCount: sql<number>`CAST(COUNT(${paperReferences.id}) AS INTEGER)`,
      sotaCount: sql<number>`CAST(COALESCE(SUM(CASE WHEN ${paperReferences.inSotaTable} = 1 THEN 1 ELSE 0 END), 0) AS INTEGER)`,
    })
    .from(papers)
    .leftJoin(paperReferences, eq(paperReferences.paperId, papers.id))
    .where(eq(papers.researchId, researchId))
    .groupBy(papers.id)
    .orderBy(desc(papers.updatedAt), desc(papers.createdAt));

  return rows;
}

async function loadBundleDecisions(executor: DbExecutor, researchId: string) {
  const noteRows = await executor
    .select({
      sessionDate: advisingNotes.sessionDate,
      decisions: advisingNotes.decisions,
    })
    .from(advisingNotes)
    .where(eq(advisingNotes.researchId, researchId))
    .orderBy(desc(advisingNotes.sessionDate), desc(advisingNotes.createdAt));

  const decisions: { sessionDate: string; text: string }[] = [];
  for (const row of noteRows) {
    const parsed = decryptJson<string[]>(row.decisions, AAD.advisingDecisions) ?? [];
    for (const item of parsed) {
      const trimmed = item.trim();
      if (trimmed) {
        decisions.push({ sessionDate: row.sessionDate, text: trimmed });
      }
    }
  }
  return decisions;
}

async function loadBundleOpenActions(executor: DbExecutor, researchId: string) {
  const rows = await executor
    .select({
      id: advisingActionItems.id,
      title: advisingActionItems.title,
      status: advisingActionItems.status,
      dueDate: advisingActionItems.dueDate,
    })
    .from(advisingActionItems)
    .where(
      and(
        eq(advisingActionItems.researchId, researchId),
        ne(advisingActionItems.status, "done"),
      ),
    )
    .orderBy(
      sql`CASE WHEN ${advisingActionItems.dueDate} IS NULL THEN 1 ELSE 0 END ASC`,
      advisingActionItems.dueDate,
      desc(advisingActionItems.createdAt),
    );

  return rows.map((row) => ({
    id: row.id,
    title: decryptString(row.title, AAD.advisingActionTitle),
    status: row.status as "open" | "in_progress",
    dueDate: row.dueDate,
  }));
}

export const researchRouter = createTRPCRouter({
  list: protectedProcedure.input(listResearchInputSchema).query(async ({ ctx, input }) => {
    const allRows = await ctx.db
      .select({
        research: researches,
        paperCount: sql<number>`CAST((SELECT COUNT(*) FROM "papers" WHERE "papers"."research_id" = "researches"."id") AS INTEGER)`,
        openActionCount: sql<number>`CAST((SELECT COUNT(*) FROM "advising_action_items" WHERE "advising_action_items"."research_id" = "researches"."id" AND "advising_action_items"."status" != 'done') AS INTEGER)`,
      })
      .from(researches)
      .orderBy(desc(researches.isPrimaryFocus), desc(researches.updatedAt), desc(researches.createdAt));

    const statusCounts = buildStatusCounts(allRows.map((entry) => entry.research));
    const filtered = allRows.filter(
      ({ research }) =>
        (input.status === "all" || research.status === input.status) &&
        matchesSearch(research, input.search),
    );

    const items = filtered.map(({ research, paperCount, openActionCount }) => {
      const decrypted = decryptResearchRow(research);
      return {
        id: decrypted.id,
        slug: decrypted.slug,
        title: decrypted.title,
        status: decrypted.status,
        isPrimaryFocus: decrypted.isPrimaryFocus,
        keywords: decrypted.keywords,
        abstractExcerpt: decrypted.abstractExcerpt,
        sourceDocUrl: decrypted.sourceDocUrl,
        workspacePath: decrypted.workspacePath,
        repoPath: decrypted.repoPath,
        zoteroCollectionKey: decrypted.zoteroCollectionKey,
        zoteroCollectionName: decrypted.zoteroCollectionName,
        artifactCount: decrypted.artifacts.length,
        paperCount: Number(paperCount),
        openActionCount: Number(openActionCount),
        createdAt: decrypted.createdAt,
        updatedAt: decrypted.updatedAt,
      };
    });

    return { items, statusCounts };
  }),

  getBySlug: protectedProcedure
    .input(z.object({ slug: researchSlugSchema }))
    .query(async ({ ctx, input }) => {
      const [entry] = await ctx.db
        .select({
          research: researches,
          paperCount: sql<number>`CAST((SELECT COUNT(*) FROM "papers" WHERE "papers"."research_id" = "researches"."id") AS INTEGER)`,
          openActionCount: sql<number>`CAST((SELECT COUNT(*) FROM "advising_action_items" WHERE "advising_action_items"."research_id" = "researches"."id" AND "advising_action_items"."status" != 'done') AS INTEGER)`,
        })
        .from(researches)
        .where(eq(researches.slug, input.slug))
        .limit(1);
      if (!entry) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
      }

      const decrypted = decryptResearchRow(entry.research);
      return {
        ...decrypted,
        artifactCount: decrypted.artifacts.length,
        paperCount: Number(entry.paperCount),
        openActionCount: Number(entry.openActionCount),
      };
    }),

  create: protectedProcedure.input(createResearchInputSchema).mutation(async ({ ctx, input }) => {
    if (input.isPrimaryFocus && input.status !== "active") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Only an active research project can be set as Primary Focus.",
      });
    }

    const created = await ctx.db.transaction(
      async (tx) => {
        await assertSlugAvailable(tx, input.slug);

        if (input.isPrimaryFocus) {
          await tx
            .update(researches)
            .set({ isPrimaryFocus: false, updatedAt: new Date() })
            .where(eq(researches.isPrimaryFocus, true));
        }

        const now = new Date();
        const [inserted] = await tx
          .insert(researches)
          .values({
            title: input.title,
            slug: input.slug,
            abstract: encryptString(input.abstract, AAD.abstract),
            keywords: input.keywords,
            status: input.status,
            isPrimaryFocus: input.isPrimaryFocus,
            sourceDocUrl: encryptString(input.sourceDocUrl, AAD.sourceDocUrl),
            workspacePath: encryptString(input.workspacePath, AAD.workspacePath),
            repoPath: encryptString(input.repoPath, AAD.repoPath),
            zoteroCollectionKey: input.zoteroCollectionKey,
            zoteroCollectionName: input.zoteroCollectionName,
            artifacts: null,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        await logAgentResearchMutation(ctx.auth, ctx.headers, inserted.id, tx);
        return inserted;
      },
      { behavior: "immediate" },
    );

    return {
      ...decryptResearchRow(created),
      artifactCount: 0,
      paperCount: 0,
      openActionCount: 0,
    };
  }),

  update: protectedProcedure.input(updateResearchInputSchema).mutation(async ({ ctx, input }) => {
    const updated = await ctx.db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(researches)
          .where(eq(researches.id, input.id))
          .limit(1);
        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
        }

        if (input.slug !== undefined && input.slug !== existing.slug) {
          await assertSlugAvailable(tx, input.slug, existing.id);
        }

        const { status: nextStatus, isPrimaryFocus: nextPrimaryFocus } = resolveUpdatedFocusState(
          existing,
          input,
        );

        if (nextPrimaryFocus && !existing.isPrimaryFocus) {
          await tx
            .update(researches)
            .set({ isPrimaryFocus: false, updatedAt: new Date() })
            .where(and(eq(researches.isPrimaryFocus, true), ne(researches.id, existing.id)));
        }

        const patch: Partial<typeof researches.$inferInsert> = {
          status: nextStatus,
          isPrimaryFocus: nextPrimaryFocus,
          updatedAt: new Date(),
        };

        if (input.title !== undefined) patch.title = input.title;
        if (input.slug !== undefined) patch.slug = input.slug;
        if (input.abstract !== undefined) patch.abstract = encryptString(input.abstract, AAD.abstract);
        if (input.keywords !== undefined) patch.keywords = input.keywords;
        if (input.sourceDocUrl !== undefined) {
          patch.sourceDocUrl = encryptString(input.sourceDocUrl, AAD.sourceDocUrl);
        }
        if (input.workspacePath !== undefined) {
          patch.workspacePath = encryptString(input.workspacePath, AAD.workspacePath);
        }
        if (input.repoPath !== undefined) {
          patch.repoPath = encryptString(input.repoPath, AAD.repoPath);
        }
        if (input.zoteroCollectionKey !== undefined) {
          patch.zoteroCollectionKey = input.zoteroCollectionKey;
        }
        if (input.zoteroCollectionName !== undefined) {
          patch.zoteroCollectionName = input.zoteroCollectionName;
        }

        const [saved] = await tx
          .update(researches)
          .set(patch)
          .where(eq(researches.id, existing.id))
          .returning();

        await logAgentResearchMutation(ctx.auth, ctx.headers, saved.id, tx);
        return saved;
      },
      { behavior: "immediate" },
    );

    const decrypted = decryptResearchRow(updated);
    const { paperCounts, openActionCounts } = await loadCountsByResearch(ctx.db, [updated.id]);
    return {
      ...decrypted,
      artifactCount: decrypted.artifacts.length,
      paperCount: paperCounts.get(updated.id) ?? 0,
      openActionCount: openActionCounts.get(updated.id) ?? 0,
    };
  }),

  setPrimaryFocus: protectedProcedure
    .input(setPrimaryFocusInputSchema)
    .mutation(async ({ ctx, input }) => {
      const updated = await ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select()
            .from(researches)
            .where(eq(researches.id, input.id))
            .limit(1);
          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
          }

          const now = new Date();
          if (input.isPrimaryFocus) {
            await tx
              .update(researches)
              .set({ isPrimaryFocus: false, updatedAt: now })
              .where(and(eq(researches.isPrimaryFocus, true), ne(researches.id, existing.id)));
          }

          const [saved] = await tx
            .update(researches)
            .set({
              isPrimaryFocus: input.isPrimaryFocus,
              status: input.isPrimaryFocus ? "active" : existing.status,
              updatedAt: now,
            })
            .where(eq(researches.id, existing.id))
            .returning();

          await logAgentResearchMutation(ctx.auth, ctx.headers, saved.id, tx);
          return saved;
        },
        { behavior: "immediate" },
      );

      const decrypted = decryptResearchRow(updated);
      const { paperCounts, openActionCounts } = await loadCountsByResearch(ctx.db, [updated.id]);
      return {
        ...decrypted,
        artifactCount: decrypted.artifacts.length,
        paperCount: paperCounts.get(updated.id) ?? 0,
        openActionCount: openActionCounts.get(updated.id) ?? 0,
      };
    }),

  delete: webOnlyProcedure.input(deleteResearchInputSchema).mutation(async ({ ctx, input }) => {
    return ctx.db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select({ id: researches.id, slug: researches.slug })
          .from(researches)
          .where(eq(researches.id, input.id))
          .limit(1);
        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
        }
        if (input.confirmSlug !== existing.slug) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Confirmation slug does not match this research project.",
          });
        }

        await tx.delete(researches).where(eq(researches.id, existing.id));
        return { deleted: true as const, id: existing.id, slug: existing.slug };
      },
      { behavior: "immediate" },
    );
  }),

  listArtifacts: protectedProcedure.input(listArtifactsInputSchema).query(async ({ ctx, input }) => {
    const [row] = await ctx.db
      .select({ artifacts: researches.artifacts })
      .from(researches)
      .where(eq(researches.id, input.researchId))
      .limit(1);
    if (!row) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
    }
    const artifacts = decryptResearchArtifacts(row.artifacts);
    return filterArtifactsByType(artifacts, input.type);
  }),

  upsertArtifact: protectedProcedure
    .input(upsertArtifactInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [row] = await tx
            .select({ id: researches.id, artifacts: researches.artifacts })
            .from(researches)
            .where(eq(researches.id, input.researchId))
            .limit(1);
          if (!row) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
          }

          const current = decryptResearchArtifacts(row.artifacts);
          const { artifacts, artifact } = upsertArtifactInList(current, input.artifact);

          await tx
            .update(researches)
            .set({
              artifacts: encryptJson(artifacts, AAD.artifacts),
              updatedAt: new Date(),
            })
            .where(eq(researches.id, row.id));

          await logAgentResearchMutation(ctx.auth, ctx.headers, row.id, tx);
          return { artifact, artifacts };
        },
        { behavior: "immediate" },
      );
    }),

  deleteArtifact: protectedProcedure
    .input(deleteArtifactInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [row] = await tx
            .select({ id: researches.id, artifacts: researches.artifacts })
            .from(researches)
            .where(eq(researches.id, input.researchId))
            .limit(1);
          if (!row) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
          }

          const current = decryptResearchArtifacts(row.artifacts);
          const { artifacts, removed } = removeArtifactFromList(current, input.artifactId);
          if (!removed) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Artifact not found." });
          }

          await tx
            .update(researches)
            .set({
              artifacts: artifacts.length > 0 ? encryptJson(artifacts, AAD.artifacts) : null,
              updatedAt: new Date(),
            })
            .where(eq(researches.id, row.id));

          await logAgentResearchMutation(ctx.auth, ctx.headers, row.id, tx);
          return { deleted: true as const, artifactId: input.artifactId, artifacts };
        },
        { behavior: "immediate" },
      );
    }),

  getContextBundle: protectedProcedure
    .input(getContextBundleInputSchema)
    .query(async ({ ctx, input }) => {
      const target = await resolveContextTargetResearch(ctx.db, input);
      const decrypted = decryptResearchRow(target);

      const [bundlePapers, recentDecisions, openActions] = await Promise.all([
        loadBundlePapers(ctx.db, target.id),
        loadBundleDecisions(ctx.db, target.id),
        loadBundleOpenActions(ctx.db, target.id),
      ]);

      const bundle = buildContextBundle({
        research: {
          title: decrypted.title,
          slug: decrypted.slug,
          status: decrypted.status,
          isPrimaryFocus: decrypted.isPrimaryFocus,
          abstract: decrypted.abstract,
          keywords: decrypted.keywords,
          sourceDocUrl: decrypted.sourceDocUrl,
          workspacePath: decrypted.workspacePath,
          repoPath: decrypted.repoPath,
          zoteroCollectionKey: decrypted.zoteroCollectionKey,
          zoteroCollectionName: decrypted.zoteroCollectionName,
        },
        artifacts: decrypted.artifacts,
        recentDecisions,
        openActions,
        papers: bundlePapers,
      });

      return {
        markdown: bundle.markdown,
        estimatedTokens: bundle.estimatedTokens,
        researchId: target.id,
        slug: target.slug,
      };
    }),
});
