import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "@/server/api/trpc";
import { mergeReferences, previewMerge } from "@/server/services/mergeReference";

const entityIdSchema = z.string().trim().min(1).max(64);
const timestampSchema = z.union([z.date(), z.number().int().nonnegative(), z.string().min(1)]);
const guardTierSchema = z.enum(["direct", "confirm_both_active"]);

const previewMergeInputSchema = z.object({
  keepId: entityIdSchema,
  duplicateId: entityIdSchema,
});

const mergeReferencesInputSchema = z.object({
  keepId: entityIdSchema,
  duplicateId: entityIdSchema,
  expectedKeepUpdatedAt: timestampSchema,
  expectedDuplicateUpdatedAt: timestampSchema,
  expectedGuardTier: guardTierSchema,
  confirmActiveZoteroDuplicate: z.boolean().optional(),
});

export const referenceMergeProcedures = {
  previewMerge: protectedProcedure.input(previewMergeInputSchema).query(({ ctx, input }) =>
    previewMerge(ctx.db, input),
  ),

  mergeReferences: protectedProcedure.input(mergeReferencesInputSchema).mutation(({ ctx, input }) =>
    mergeReferences(
      ctx.db,
      input,
      ctx.auth.type === "api_token"
        ? { type: "api_token", userId: ctx.auth.userId, tokenPrefix: ctx.auth.tokenPrefix }
        : { type: "web_session", userId: ctx.auth.userId },
    ),
  ),
};

export const referenceMergeRouter = createTRPCRouter(referenceMergeProcedures);
