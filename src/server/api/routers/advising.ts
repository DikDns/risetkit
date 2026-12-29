import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, isNotNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { normalizeOptionalString } from "@/lib/research/artifacts";
import { createTRPCRouter, protectedProcedure, webOnlyProcedure } from "@/server/api/trpc";
import { writeAuditLog } from "@/server/audit";
import { decryptJson, decryptString, encryptJson, encryptString } from "@/server/crypto";
import { db } from "@/server/db";
import { advisingActionItems, advisingNotes, papers, researches } from "@/server/db/schema";
import { hashClientIp } from "@/server/rate-limit";

const ACTION_STATUSES = ["open", "in_progress", "done"] as const;
type ActionStatus = (typeof ACTION_STATUSES)[number];

const AAD = {
  noteTitle: "advisingNotes.title",
  noteAdvisor: "advisingNotes.advisor",
  noteSummary: "advisingNotes.summary",
  noteDecisions: "advisingNotes.decisions",
  actionTitle: "advisingActionItems.title",
} as const;

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const NOTE_TITLE_MAX_LENGTH = 200;
const ADVISOR_MAX_LENGTH = 120;
const SUMMARY_MAX_LENGTH = 50_000;
const DECISION_MAX_LENGTH = 500;
const ACTION_TITLE_MAX_LENGTH = 300;
const CLIENT_REQUEST_ID_MAX_LENGTH = 128;

type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type NoteRow = typeof advisingNotes.$inferSelect;
type ActionRow = typeof advisingActionItems.$inferSelect;

type AuthContext =
  | { type: "web_session"; userId: string }
  | { type: "api_token"; userId: string; tokenPrefix: string; tokenLabel: string };

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, "Must be a valid YYYY-MM-DD date.");

const createOptionalDateSchema = z
  .string()
  .max(20)
  .nullable()
  .optional()
  .transform((value) => normalizeOptionalString(value))
  .refine((value) => value === null || isValidIsoDate(value), "Must be a valid YYYY-MM-DD date.");

const updateOptionalDateSchema = z
  .string()
  .max(20)
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? undefined : normalizeOptionalString(value)))
  .refine(
    (value) => value === undefined || value === null || isValidIsoDate(value),
    "Must be a valid YYYY-MM-DD date.",
  );

function createOptionalStringSchema(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => normalizeOptionalString(value));
}

function updateOptionalStringSchema(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? undefined : normalizeOptionalString(value)));
}

const actionStatusSchema = z.enum(ACTION_STATUSES);

const decisionsSchema = z
  .array(z.string().trim().max(DECISION_MAX_LENGTH))
  .max(50)
  .transform((items) => items.filter((item) => item.length > 0));

const inlineActionItemInputSchema = z.object({
  title: z.string().trim().min(1, "Action title is required.").max(ACTION_TITLE_MAX_LENGTH),
  status: actionStatusSchema.default("open"),
  dueDate: createOptionalDateSchema,
});

const listNotesInputSchema = z.object({
  researchId: z.string().min(1),
  paperId: z.string().min(1).optional(),
});

const createNoteInputSchema = z.object({
  researchId: z.string().min(1),
  paperId: createOptionalStringSchema(64),
  sessionDate: isoDateSchema,
  title: z.string().trim().min(1, "Title is required.").max(NOTE_TITLE_MAX_LENGTH),
  advisor: createOptionalStringSchema(ADVISOR_MAX_LENGTH),
  summary: z.string().max(SUMMARY_MAX_LENGTH).default(""),
  decisions: decisionsSchema.default([]),
  actionItems: z.array(inlineActionItemInputSchema).max(50).default([]),
  clientRequestId: createOptionalStringSchema(CLIENT_REQUEST_ID_MAX_LENGTH),
});

const updateNoteInputSchema = z.object({
  id: z.string().min(1),
  paperId: updateOptionalStringSchema(64),
  sessionDate: isoDateSchema.optional(),
  title: z.string().trim().min(1, "Title is required.").max(NOTE_TITLE_MAX_LENGTH).optional(),
  advisor: updateOptionalStringSchema(ADVISOR_MAX_LENGTH),
  summary: z.string().max(SUMMARY_MAX_LENGTH).optional(),
  decisions: decisionsSchema.optional(),
});

const deleteIdInputSchema = z.object({
  id: z.string().min(1),
});

const listActionsInputSchema = z.object({
  researchId: z.string().min(1),
  includeDone: z.boolean().optional(),
  openOnly: z.boolean().optional(),
});

const createActionInputSchema = z.object({
  researchId: z.string().min(1),
  advisingNoteId: createOptionalStringSchema(64),
  title: z.string().trim().min(1, "Action title is required.").max(ACTION_TITLE_MAX_LENGTH),
  status: actionStatusSchema.default("open"),
  dueDate: createOptionalDateSchema,
});

const updateActionInputSchema = z.object({
  id: z.string().min(1),
  advisingNoteId: updateOptionalStringSchema(64),
  title: z.string().trim().min(1, "Action title is required.").max(ACTION_TITLE_MAX_LENGTH).optional(),
  status: actionStatusSchema.optional(),
  dueDate: updateOptionalDateSchema,
});

const updateActionStatusInputSchema = z.object({
  id: z.string().min(1),
  status: actionStatusSchema,
});

function deriveActorProvenance(auth: AuthContext): {
  createdVia: "web" | "api_token";
  actorLabel: string | null;
} {
  if (auth.type === "api_token") {
    return { createdVia: "api_token", actorLabel: auth.tokenLabel };
  }
  return { createdVia: "web", actorLabel: null };
}

function resolveCompletedAt(
  nextStatus: ActionStatus,
  previousStatus?: ActionStatus,
  previousCompletedAt?: Date | null,
): Date | null {
  if (nextStatus !== "done") return null;
  if (previousStatus === "done" && previousCompletedAt) return previousCompletedAt;
  return new Date();
}

function decryptActionRow(row: ActionRow) {
  return {
    id: row.id,
    advisingNoteId: row.advisingNoteId,
    researchId: row.researchId,
    title: decryptString(row.title, AAD.actionTitle),
    status: row.status,
    dueDate: row.dueDate,
    completedAt: row.completedAt,
    createdVia: row.createdVia,
    actorLabel: row.actorLabel,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function decryptNoteRow(row: NoteRow) {
  return {
    id: row.id,
    researchId: row.researchId,
    paperId: row.paperId,
    sessionDate: row.sessionDate,
    title: decryptString(row.title, AAD.noteTitle),
    advisor: decryptString(row.advisor, AAD.noteAdvisor),
    summary: decryptString(row.summary, AAD.noteSummary),
    decisions: decryptJson<string[]>(row.decisions, AAD.noteDecisions) ?? [],
    createdVia: row.createdVia,
    actorLabel: row.actorLabel,
    clientRequestId: row.clientRequestId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function assertResearchExists(executor: DbExecutor, researchId: string) {
  const [research] = await executor
    .select({ id: researches.id })
    .from(researches)
    .where(eq(researches.id, researchId))
    .limit(1);
  if (!research) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Research project not found." });
  }
}

async function assertPaperBelongsToResearch(
  executor: DbExecutor,
  paperId: string,
  researchId: string,
): Promise<string> {
  const [paper] = await executor
    .select({ id: papers.id, researchId: papers.researchId, title: papers.title })
    .from(papers)
    .where(eq(papers.id, paperId))
    .limit(1);
  if (!paper || paper.researchId !== researchId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Paper does not belong to the target research project.",
    });
  }
  return paper.title;
}

async function assertNoteBelongsToResearch(
  executor: DbExecutor,
  advisingNoteId: string,
  researchId: string,
): Promise<{ id: string; sessionDate: string; title: string }> {
  const [note] = await executor
    .select({
      id: advisingNotes.id,
      researchId: advisingNotes.researchId,
      sessionDate: advisingNotes.sessionDate,
      title: advisingNotes.title,
    })
    .from(advisingNotes)
    .where(eq(advisingNotes.id, advisingNoteId))
    .limit(1);
  if (!note || note.researchId !== researchId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Advising note does not belong to the target research project.",
    });
  }
  return {
    id: note.id,
    sessionDate: note.sessionDate,
    title: decryptString(note.title, AAD.noteTitle),
  };
}

async function logAgentAdvisingMutation(
  auth: AuthContext,
  headers: Headers,
  targetType: "advisingNote" | "advisingAction",
  targetId: string,
  tx: DbTransaction,
) {
  if (auth.type !== "api_token") return;
  await writeAuditLog(
    {
      actorType: "api_token",
      action: "agent_mutation",
      userId: auth.userId,
      tokenPrefix: auth.tokenPrefix,
      ipHash: hashClientIp(headers),
      target: { type: targetType, id: targetId },
    },
    tx,
  );
}

async function loadLinkedNoteSummary(
  executor: DbExecutor,
  advisingNoteId: string | null,
): Promise<{ id: string; sessionDate: string; title: string } | null> {
  if (!advisingNoteId) return null;
  const [note] = await executor
    .select({
      id: advisingNotes.id,
      sessionDate: advisingNotes.sessionDate,
      title: advisingNotes.title,
    })
    .from(advisingNotes)
    .where(eq(advisingNotes.id, advisingNoteId))
    .limit(1);
  if (!note) return null;
  return {
    id: note.id,
    sessionDate: note.sessionDate,
    title: decryptString(note.title, AAD.noteTitle),
  };
}

async function loadPaperTitle(executor: DbExecutor, paperId: string | null): Promise<string | null> {
  if (!paperId) return null;
  const [paper] = await executor
    .select({ title: papers.title })
    .from(papers)
    .where(eq(papers.id, paperId))
    .limit(1);
  return paper?.title ?? null;
}

export const advisingRouter = createTRPCRouter({
  listNotes: protectedProcedure.input(listNotesInputSchema).query(async ({ ctx, input }) => {
    const condition = input.paperId
      ? and(eq(advisingNotes.researchId, input.researchId), eq(advisingNotes.paperId, input.paperId))
      : eq(advisingNotes.researchId, input.researchId);

    const [noteRows, actionRows] = await ctx.db.batch([
      ctx.db
        .select({
          note: advisingNotes,
          paperTitle: papers.title,
        })
        .from(advisingNotes)
        .leftJoin(papers, eq(advisingNotes.paperId, papers.id))
        .where(condition)
        .orderBy(desc(advisingNotes.sessionDate), desc(advisingNotes.createdAt)),
      ctx.db
        .select()
        .from(advisingActionItems)
        .where(
          and(
            eq(advisingActionItems.researchId, input.researchId),
            isNotNull(advisingActionItems.advisingNoteId),
          ),
        )
        .orderBy(asc(advisingActionItems.createdAt)),
    ]);

    if (noteRows.length === 0) return [];

    const actionsByNoteId = new Map<string, ReturnType<typeof decryptActionRow>[]>();
    for (const action of actionRows) {
      if (!action.advisingNoteId) continue;
      const list = actionsByNoteId.get(action.advisingNoteId) ?? [];
      list.push(decryptActionRow(action));
      actionsByNoteId.set(action.advisingNoteId, list);
    }

    return noteRows.map(({ note, paperTitle }) => ({
      ...decryptNoteRow(note),
      paperTitle: paperTitle ?? null,
      actionItems: actionsByNoteId.get(note.id) ?? [],
    }));
  }),

  createNote: protectedProcedure.input(createNoteInputSchema).mutation(async ({ ctx, input }) => {
    return ctx.db.transaction(
      async (tx) => {
        await assertResearchExists(tx, input.researchId);
        const paperTitle = input.paperId
          ? await assertPaperBelongsToResearch(tx, input.paperId, input.researchId)
          : null;

        if (input.clientRequestId) {
          const [existing] = await tx
            .select()
            .from(advisingNotes)
            .where(eq(advisingNotes.clientRequestId, input.clientRequestId))
            .limit(1);

          if (existing) {
            if (existing.researchId !== input.researchId) {
              throw new TRPCError({
                code: "CONFLICT",
                message: "Client request ID already belongs to another research project.",
              });
            }
            const existingActions = await tx
              .select()
              .from(advisingActionItems)
              .where(eq(advisingActionItems.advisingNoteId, existing.id))
              .orderBy(asc(advisingActionItems.createdAt));
            const existingPaperTitle = await loadPaperTitle(tx, existing.paperId);
            return {
              ...decryptNoteRow(existing),
              paperTitle: existingPaperTitle,
              actionItems: existingActions.map(decryptActionRow),
              deduplicated: true,
            };
          }
        }

        const { createdVia, actorLabel } = deriveActorProvenance(ctx.auth);
        const now = new Date();
        const [insertedNote] = await tx
          .insert(advisingNotes)
          .values({
            researchId: input.researchId,
            paperId: input.paperId,
            sessionDate: input.sessionDate,
            title: encryptString(input.title, AAD.noteTitle),
            advisor: encryptString(input.advisor, AAD.noteAdvisor),
            summary: encryptString(input.summary, AAD.noteSummary),
            decisions:
              input.decisions.length > 0
                ? encryptJson(input.decisions, AAD.noteDecisions)
                : null,
            createdVia,
            actorLabel,
            clientRequestId: input.clientRequestId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();

        const insertedActions: ActionRow[] =
          input.actionItems.length > 0
            ? await tx
                .insert(advisingActionItems)
                .values(
                  input.actionItems.map((item) => ({
                    advisingNoteId: insertedNote.id,
                    researchId: input.researchId,
                    title: encryptString(item.title, AAD.actionTitle),
                    status: item.status,
                    dueDate: item.dueDate,
                    completedAt: resolveCompletedAt(item.status),
                    createdVia,
                    actorLabel,
                    createdAt: now,
                    updatedAt: now,
                  })),
                )
                .returning()
            : [];

        await logAgentAdvisingMutation(ctx.auth, ctx.headers, "advisingNote", insertedNote.id, tx);

        return {
          ...decryptNoteRow(insertedNote),
          paperTitle,
          actionItems: insertedActions.map(decryptActionRow),
          deduplicated: false,
        };
      },
      { behavior: "immediate" },
    );
  }),

  updateNote: protectedProcedure.input(updateNoteInputSchema).mutation(async ({ ctx, input }) => {
    return ctx.db.transaction(
      async (tx) => {
        const [existing] = await tx
          .select()
          .from(advisingNotes)
          .where(eq(advisingNotes.id, input.id))
          .limit(1);
        if (!existing) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Advising note not found." });
        }

        if (input.paperId !== undefined && input.paperId !== null) {
          await assertPaperBelongsToResearch(tx, input.paperId, existing.researchId);
        }

        const patch: Partial<typeof advisingNotes.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (input.paperId !== undefined) patch.paperId = input.paperId;
        if (input.sessionDate !== undefined) patch.sessionDate = input.sessionDate;
        if (input.title !== undefined) patch.title = encryptString(input.title, AAD.noteTitle);
        if (input.advisor !== undefined) {
          patch.advisor = encryptString(input.advisor, AAD.noteAdvisor);
        }
        if (input.summary !== undefined) {
          patch.summary = encryptString(input.summary, AAD.noteSummary);
        }
        if (input.decisions !== undefined) {
          patch.decisions =
            input.decisions.length > 0
              ? encryptJson(input.decisions, AAD.noteDecisions)
              : null;
        }

        const [updated] = await tx
          .update(advisingNotes)
          .set(patch)
          .where(eq(advisingNotes.id, existing.id))
          .returning();

        const [linkedActions, paperTitle] = await Promise.all([
          tx
            .select()
            .from(advisingActionItems)
            .where(eq(advisingActionItems.advisingNoteId, updated.id))
            .orderBy(asc(advisingActionItems.createdAt)),
          loadPaperTitle(tx, updated.paperId),
        ]);

        await logAgentAdvisingMutation(ctx.auth, ctx.headers, "advisingNote", updated.id, tx);

        return {
          ...decryptNoteRow(updated),
          paperTitle,
          actionItems: linkedActions.map(decryptActionRow),
        };
      },
      { behavior: "immediate" },
    );
  }),

  deleteNote: webOnlyProcedure.input(deleteIdInputSchema).mutation(async ({ ctx, input }) => {
    const [deleted] = await ctx.db
      .delete(advisingNotes)
      .where(eq(advisingNotes.id, input.id))
      .returning({ id: advisingNotes.id });
    if (!deleted) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Advising note not found." });
    }
    return { deleted: true as const, id: deleted.id };
  }),

  listActions: protectedProcedure.input(listActionsInputSchema).query(async ({ ctx, input }) => {
    const filterOpenOnly = input.openOnly ?? input.includeDone === false;
    const whereClause = filterOpenOnly
      ? and(
          eq(advisingActionItems.researchId, input.researchId),
          ne(advisingActionItems.status, "done"),
        )
      : eq(advisingActionItems.researchId, input.researchId);

    const rowsQuery = ctx.db
      .select({
        action: advisingActionItems,
        noteId: advisingNotes.id,
        noteSessionDate: advisingNotes.sessionDate,
        noteTitle: advisingNotes.title,
      })
      .from(advisingActionItems)
      .leftJoin(advisingNotes, eq(advisingActionItems.advisingNoteId, advisingNotes.id))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${advisingActionItems.status} = 'done' THEN 1 ELSE 0 END ASC`,
        sql`CASE WHEN ${advisingActionItems.dueDate} IS NULL THEN 1 ELSE 0 END ASC`,
        asc(advisingActionItems.dueDate),
        desc(advisingActionItems.createdAt),
      );

    let rows;
    const counts = { open: 0, inProgress: 0, done: 0, openTotal: 0 };

    if (filterOpenOnly) {
      const [fetchedRows, statusCountRows] = await ctx.db.batch([
        rowsQuery,
        ctx.db
          .select({
            status: advisingActionItems.status,
            count: sql<number>`CAST(COUNT(*) AS INTEGER)`,
          })
          .from(advisingActionItems)
          .where(eq(advisingActionItems.researchId, input.researchId))
          .groupBy(advisingActionItems.status),
      ]);
      rows = fetchedRows;
      for (const entry of statusCountRows) {
        if (entry.status === "open") counts.open = entry.count;
        if (entry.status === "in_progress") counts.inProgress = entry.count;
        if (entry.status === "done") counts.done = entry.count;
      }
    } else {
      rows = await rowsQuery;
      for (const entry of rows) {
        if (entry.action.status === "open") counts.open += 1;
        else if (entry.action.status === "in_progress") counts.inProgress += 1;
        else if (entry.action.status === "done") counts.done += 1;
      }
    }
    counts.openTotal = counts.open + counts.inProgress;

    const decryptedNoteTitleCache = new Map<string, string>();
    const items = rows.map(({ action, noteId, noteSessionDate, noteTitle }) => {
      let note: { id: string; sessionDate: string; title: string } | null = null;
      if (noteId && noteSessionDate && noteTitle !== null) {
        let decryptedTitle = decryptedNoteTitleCache.get(noteId);
        if (decryptedTitle === undefined) {
          decryptedTitle = decryptString(noteTitle, AAD.noteTitle);
          decryptedNoteTitleCache.set(noteId, decryptedTitle);
        }
        note = { id: noteId, sessionDate: noteSessionDate, title: decryptedTitle };
      }
      return {
        ...decryptActionRow(action),
        note,
      };
    });

    return { items, counts };
  }),

  createAction: protectedProcedure
    .input(createActionInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          await assertResearchExists(tx, input.researchId);
          const linkedNote = input.advisingNoteId
            ? await assertNoteBelongsToResearch(tx, input.advisingNoteId, input.researchId)
            : null;

          const { createdVia, actorLabel } = deriveActorProvenance(ctx.auth);
          const now = new Date();
          const [inserted] = await tx
            .insert(advisingActionItems)
            .values({
              researchId: input.researchId,
              advisingNoteId: input.advisingNoteId,
              title: encryptString(input.title, AAD.actionTitle),
              status: input.status,
              dueDate: input.dueDate,
              completedAt: resolveCompletedAt(input.status),
              createdVia,
              actorLabel,
              createdAt: now,
              updatedAt: now,
            })
            .returning();

          await logAgentAdvisingMutation(
            ctx.auth,
            ctx.headers,
            "advisingAction",
            inserted.id,
            tx,
          );

          return { ...decryptActionRow(inserted), note: linkedNote };
        },
        { behavior: "immediate" },
      );
    }),

  updateAction: protectedProcedure
    .input(updateActionInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select()
            .from(advisingActionItems)
            .where(eq(advisingActionItems.id, input.id))
            .limit(1);
          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Action item not found." });
          }

          if (input.advisingNoteId !== undefined && input.advisingNoteId !== null) {
            await assertNoteBelongsToResearch(tx, input.advisingNoteId, existing.researchId);
          }

          const patch: Partial<typeof advisingActionItems.$inferInsert> = {
            updatedAt: new Date(),
          };
          if (input.advisingNoteId !== undefined) patch.advisingNoteId = input.advisingNoteId;
          if (input.title !== undefined) {
            patch.title = encryptString(input.title, AAD.actionTitle);
          }
          if (input.dueDate !== undefined) patch.dueDate = input.dueDate;
          if (input.status !== undefined) {
            patch.status = input.status;
            patch.completedAt = resolveCompletedAt(
              input.status,
              existing.status,
              existing.completedAt,
            );
          }

          const [updated] = await tx
            .update(advisingActionItems)
            .set(patch)
            .where(eq(advisingActionItems.id, existing.id))
            .returning();

          const linkedNote = await loadLinkedNoteSummary(tx, updated.advisingNoteId);
          await logAgentAdvisingMutation(ctx.auth, ctx.headers, "advisingAction", updated.id, tx);

          return { ...decryptActionRow(updated), note: linkedNote };
        },
        { behavior: "immediate" },
      );
    }),

  updateActionStatus: protectedProcedure
    .input(updateActionStatusInputSchema)
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(
        async (tx) => {
          const [existing] = await tx
            .select()
            .from(advisingActionItems)
            .where(eq(advisingActionItems.id, input.id))
            .limit(1);
          if (!existing) {
            throw new TRPCError({ code: "NOT_FOUND", message: "Action item not found." });
          }

          const [updated] = await tx
            .update(advisingActionItems)
            .set({
              status: input.status,
              completedAt: resolveCompletedAt(
                input.status,
                existing.status,
                existing.completedAt,
              ),
              updatedAt: new Date(),
            })
            .where(eq(advisingActionItems.id, existing.id))
            .returning();

          const linkedNote = await loadLinkedNoteSummary(tx, updated.advisingNoteId);
          await logAgentAdvisingMutation(ctx.auth, ctx.headers, "advisingAction", updated.id, tx);

          return { ...decryptActionRow(updated), note: linkedNote };
        },
        { behavior: "immediate" },
      );
    }),

  deleteAction: webOnlyProcedure.input(deleteIdInputSchema).mutation(async ({ ctx, input }) => {
    const [deleted] = await ctx.db
      .delete(advisingActionItems)
      .where(eq(advisingActionItems.id, input.id))
      .returning({ id: advisingActionItems.id });
    if (!deleted) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Action item not found." });
    }
    return { deleted: true as const, id: deleted.id };
  }),
});
