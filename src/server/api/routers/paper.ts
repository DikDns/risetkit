import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  DEFAULT_PROPOSED_ROW_LABEL,
  DEFAULT_SOTA_COLUMNS,
  hasVisibleSotaColumn,
  normalizeProposedRow,
  normalizeSotaColumns,
  proposedRowSchema,
  sotaColumnKeySchema,
  sotaColumnsInputSchema,
  type ProposedRow,
  type SotaColumn,
} from "@/lib/sota/columns";
import { serializeConflictPayload, type ProposedCellConflict } from "@/lib/sota/conflict";
import { createTRPCRouter, protectedProcedure, webOnlyProcedure } from "@/server/api/trpc";
import { writeAuditLog } from "@/server/audit";
import { decryptJson, decryptString, encryptJson, encryptString } from "@/server/crypto";
import { type db } from "@/server/db";
import { paperReferences, papers, researches } from "@/server/db/schema";

const AAD_PAPER_ABSTRACT = "papers.abstract";
const AAD_PAPER_DOC_URL = "papers.docUrl";
const AAD_PAPER_PROPOSED_ROW = "papers.proposedRow";

const paperTypes = [
  "thesis",
  "proposal",
  "journal_article",
  "conference_paper",
  "presentation",
  "other",
] as const;

const paperStatuses = ["draft", "review", "submitted", "published", "archived"] as const;

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ApiTokenAuth = { type: "api_token"; userId: string; tokenPrefix: string };
type AuthContext = { type: "web_session"; userId: string } | ApiTokenAuth;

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
    { message: "Document URL must use http:// or https://." },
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

const listPapersInputSchema = z.object({
  researchId: z.string().min(1),
  type: z.enum(paperTypes).optional(),
  status: z.enum(paperStatuses).optional(),
});

const paperIdInputSchema = z.object({
  id: z.string().min(1),
});

const createPaperInputSchema = z.object({
  researchId: z.string().min(1),
  title: z.string().trim().min(1).max(300),
  type: z.enum(paperTypes).default("journal_article"),
  status: z.enum(paperStatuses).default("draft"),
  abstract: optionalNullableTextSchema,
  keywords: z.array(z.string().trim().min(1)).nullable().optional(),
  docUrl: optionalNullableHttpUrlSchema,
  zoteroCollectionKey: optionalTrimmedNullableStringSchema,
  zoteroCollectionName: optionalTrimmedNullableStringSchema,
  sotaColumns: sotaColumnsInputSchema.optional(),
  proposedRow: proposedRowSchema.nullable().optional(),
});

const updatePaperInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(300).optional(),
  type: z.enum(paperTypes).optional(),
  status: z.enum(paperStatuses).optional(),
  abstract: optionalNullableTextSchema,
  keywords: z.array(z.string().trim().min(1)).nullable().optional(),
  docUrl: optionalNullableHttpUrlSchema,
  zoteroCollectionKey: optionalTrimmedNullableStringSchema,
  zoteroCollectionName: optionalTrimmedNullableStringSchema,
  proposedRow: proposedRowSchema.nullable().optional(),
});

const updateSotaColumnsInputSchema = z.object({
  paperId: z.string().min(1),
  columns: sotaColumnsInputSchema,
});

const patchProposedCellInputSchema = z
  .object({
    paperId: z.string().min(1),
    label: z.string().optional(),
    key: sotaColumnKeySchema.optional(),
    value: z.string().optional(),
    expectedUpdatedAt: expectedUpdatedAtSchema,
    force: z.boolean().optional().default(false),
  })
  .refine(
    (data) => {
      const hasLabel = data.label !== undefined;
      const hasCell = data.key !== undefined && data.value !== undefined;
      const hasPartialCell = (data.key !== undefined) !== (data.value !== undefined);
      return !hasPartialCell && (hasLabel || hasCell);
    },
    { message: "Provide label, or both key and value." },
  );

type PaperRow = typeof papers.$inferSelect;

function nextUpdatedAt(previous: Date): Date {
  const now = Date.now();
  return new Date(now > previous.getTime() ? now : previous.getTime() + 1);
}

function decryptPaper(row: PaperRow) {
  return {
    id: row.id,
    researchId: row.researchId,
    title: row.title,
    type: row.type,
    status: row.status,
    abstract: decryptString(row.abstract, AAD_PAPER_ABSTRACT),
    keywords: row.keywords,
    docUrl: decryptString(row.docUrl, AAD_PAPER_DOC_URL),
    zoteroCollectionKey: row.zoteroCollectionKey,
    zoteroCollectionName: row.zoteroCollectionName,
    sotaColumns: normalizeSotaColumns(row.sotaColumns as SotaColumn[]),
    proposedRow: normalizeProposedRow(decryptJson<unknown>(row.proposedRow, AAD_PAPER_PROPOSED_ROW)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function logAgentPaperMutation(auth: AuthContext, paperId: string, tx?: DbTransaction) {
  if (auth.type !== "api_token") return;
  await writeAuditLog(
    {
      actorType: "api_token",
      action: "agent_mutation",
      userId: auth.userId,
      tokenPrefix: auth.tokenPrefix,
      target: { type: "paper", id: paperId },
    },
    tx,
  );
}

export const paperRouter = createTRPCRouter({
  list: protectedProcedure.input(listPapersInputSchema).query(async ({ ctx, input }) => {
    const conditions = [eq(papers.researchId, input.researchId)];
    if (input.type) conditions.push(eq(papers.type, input.type));
    if (input.status) conditions.push(eq(papers.status, input.status));

    const rows = await ctx.db
      .select({
        paper: papers,
        refCount: sql<number>`COUNT(${paperReferences.id})`,
        sotaCount: sql<number>`COALESCE(SUM(CASE WHEN ${paperReferences.inSotaTable} = 1 THEN 1 ELSE 0 END), 0)`,
      })
      .from(papers)
      .leftJoin(paperReferences, eq(paperReferences.paperId, papers.id))
      .where(and(...conditions))
      .groupBy(papers.id)
      .orderBy(desc(papers.createdAt), asc(papers.id));

    return rows.map(({ paper, refCount, sotaCount }) => ({
      ...decryptPaper(paper),
      refCount: Number(refCount),
      sotaCount: Number(sotaCount),
    }));
  }),

  get: protectedProcedure.input(paperIdInputSchema).query(async ({ ctx, input }) => {
    const [row] = await ctx.db
      .select({
        paper: papers,
        researchId: researches.id,
        researchSlug: researches.slug,
        researchTitle: researches.title,
        researchZoteroCollectionKey: researches.zoteroCollectionKey,
        researchZoteroCollectionName: researches.zoteroCollectionName,
        refCount: sql<number>`(SELECT COUNT(*) FROM "paper_references" WHERE "paper_references"."paper_id" = "papers"."id")`,
        sotaCount: sql<number>`(SELECT COUNT(*) FROM "paper_references" WHERE "paper_references"."paper_id" = "papers"."id" AND "paper_references"."in_sota_table" = 1)`,
      })
      .from(papers)
      .innerJoin(researches, eq(papers.researchId, researches.id))
      .where(eq(papers.id, input.id))
      .limit(1);

    if (!row) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
    }

    const decrypted = decryptPaper(row.paper);
    const hasOverride = decrypted.zoteroCollectionKey !== null;
    const zoteroCollectionSource = hasOverride
      ? ("override" as const)
      : row.researchZoteroCollectionKey !== null
        ? ("inherited" as const)
        : ("none" as const);

    return {
      ...decrypted,
      refCount: Number(row.refCount),
      sotaCount: Number(row.sotaCount),
      effectiveZoteroCollectionKey: decrypted.zoteroCollectionKey ?? row.researchZoteroCollectionKey,
      effectiveZoteroCollectionName: hasOverride
        ? decrypted.zoteroCollectionName
        : row.researchZoteroCollectionName,
      zoteroCollectionSource,
      research: {
        id: row.researchId,
        slug: row.researchSlug,
        title: row.researchTitle,
        zoteroCollectionKey: row.researchZoteroCollectionKey,
        zoteroCollectionName: row.researchZoteroCollectionName,
      },
    };
  }),

  create: protectedProcedure.input(createPaperInputSchema).mutation(async ({ ctx, input }) => {
    const [parent] = await ctx.db
      .select({ id: researches.id })
      .from(researches)
      .where(eq(researches.id, input.researchId))
      .limit(1);

    if (!parent) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
    }

    const columns = normalizeSotaColumns(input.sotaColumns ?? DEFAULT_SOTA_COLUMNS);
    const now = new Date();
    const [created] = await ctx.db
      .insert(papers)
      .values({
        researchId: input.researchId,
        title: input.title,
        type: input.type,
        status: input.status,
        abstract: encryptString(input.abstract ?? null, AAD_PAPER_ABSTRACT),
        keywords: input.keywords ?? null,
        docUrl: encryptString(input.docUrl ?? null, AAD_PAPER_DOC_URL),
        zoteroCollectionKey: input.zoteroCollectionKey ?? null,
        zoteroCollectionName: input.zoteroCollectionName ?? null,
        sotaColumns: columns,
        proposedRow: encryptJson(input.proposedRow ?? null, AAD_PAPER_PROPOSED_ROW),
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not create paper." });
    }

    await logAgentPaperMutation(ctx.auth, created.id);
    return decryptPaper(created);
  }),

  update: protectedProcedure.input(updatePaperInputSchema).mutation(async ({ ctx, input }) => {
    const [existing] = await ctx.db.select().from(papers).where(eq(papers.id, input.id)).limit(1);
    if (!existing) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
    }

    const updates: Partial<typeof papers.$inferInsert> = {
      updatedAt: nextUpdatedAt(existing.updatedAt),
    };
    if (input.title !== undefined) updates.title = input.title;
    if (input.type !== undefined) updates.type = input.type;
    if (input.status !== undefined) updates.status = input.status;
    if (input.abstract !== undefined) {
      updates.abstract = encryptString(input.abstract, AAD_PAPER_ABSTRACT);
    }
    if (input.keywords !== undefined) updates.keywords = input.keywords;
    if (input.docUrl !== undefined) {
      updates.docUrl = encryptString(input.docUrl, AAD_PAPER_DOC_URL);
    }
    if (input.zoteroCollectionKey !== undefined) {
      updates.zoteroCollectionKey = input.zoteroCollectionKey;
    }
    if (input.zoteroCollectionName !== undefined) {
      updates.zoteroCollectionName = input.zoteroCollectionName;
    }
    if (input.proposedRow !== undefined) {
      updates.proposedRow = encryptJson(input.proposedRow, AAD_PAPER_PROPOSED_ROW);
    }

    const [updated] = await ctx.db
      .update(papers)
      .set(updates)
      .where(eq(papers.id, input.id))
      .returning();

    if (!updated) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
    }

    await logAgentPaperMutation(ctx.auth, updated.id);
    return decryptPaper(updated);
  }),

  delete: webOnlyProcedure.input(paperIdInputSchema).mutation(async ({ ctx, input }) => {
    const [deleted] = await ctx.db
      .delete(papers)
      .where(eq(papers.id, input.id))
      .returning({ id: papers.id });

    if (!deleted) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
    }

    return { deleted: true, id: deleted.id };
  }),

  updateSotaColumns: protectedProcedure
    .input(updateSotaColumnsInputSchema)
    .mutation(async ({ ctx, input }) => {
      const normalized = normalizeSotaColumns(input.columns);
      if (!hasVisibleSotaColumn(normalized)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "At least one SOTA column must remain visible.",
        });
      }

      return ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select({ id: papers.id, updatedAt: papers.updatedAt })
            .from(papers)
            .where(eq(papers.id, input.paperId))
            .limit(1);

          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
          }

          const updatedAt = nextUpdatedAt(existing.updatedAt);
          const [updated] = await tx
            .update(papers)
            .set({ sotaColumns: normalized, updatedAt })
            .where(eq(papers.id, input.paperId))
            .returning({
              id: papers.id,
              sotaColumns: papers.sotaColumns,
              updatedAt: papers.updatedAt,
            });

          if (!updated) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
          }

          await logAgentPaperMutation(ctx.auth, updated.id, tx);
          return {
            id: updated.id,
            sotaColumns: normalizeSotaColumns(updated.sotaColumns as SotaColumn[]),
            updatedAt: updated.updatedAt,
          };
        },
        { behavior: "immediate" },
      );
    }),

  patchProposedCell: protectedProcedure
    .input(patchProposedCellInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select({
              id: papers.id,
              proposedRow: papers.proposedRow,
              updatedAt: papers.updatedAt,
            })
            .from(papers)
            .where(eq(papers.id, input.paperId))
            .limit(1);

          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Paper not found." });
          }

          const currentProposedRow = normalizeProposedRow(
            decryptJson<unknown>(existing.proposedRow, AAD_PAPER_PROPOSED_ROW),
          );

          if (!input.force && existing.updatedAt.getTime() !== input.expectedUpdatedAt) {
            const field = input.key !== undefined ? "cell" : "label";
            const latestValue =
              input.key !== undefined
                ? (currentProposedRow?.cells[input.key] ?? "")
                : (currentProposedRow?.label ?? DEFAULT_PROPOSED_ROW_LABEL);
            const conflict: ProposedCellConflict = {
              type: "proposed_cell_conflict",
              paperId: existing.id,
              field,
              ...(input.key !== undefined ? { columnKey: input.key } : {}),
              latestValue,
              latestProposedRow: currentProposedRow,
              updatedAt: existing.updatedAt.toISOString(),
              updatedAtMs: existing.updatedAt.getTime(),
            };
            throw new TRPCError({
              code: "CONFLICT",
              message: serializeConflictPayload(conflict),
              cause: conflict,
            });
          }

          const base: ProposedRow = currentProposedRow ?? {
            label: DEFAULT_PROPOSED_ROW_LABEL,
            cells: {},
          };
          const nextProposedRow: ProposedRow = {
            label: input.label !== undefined ? input.label : base.label,
            cells:
              input.key !== undefined && input.value !== undefined
                ? { ...base.cells, [input.key]: input.value }
                : { ...base.cells },
          };

          const updatedAt = nextUpdatedAt(existing.updatedAt);
          await tx
            .update(papers)
            .set({
              proposedRow: encryptJson(nextProposedRow, AAD_PAPER_PROPOSED_ROW),
              updatedAt,
            })
            .where(eq(papers.id, existing.id));

          await logAgentPaperMutation(ctx.auth, existing.id, tx);
          return {
            paperId: existing.id,
            proposedRow: nextProposedRow,
            updatedAt,
          };
        },
        { behavior: "immediate" },
      );
    }),
});
