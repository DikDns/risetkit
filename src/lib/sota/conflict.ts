import { z } from "zod";
import { proposedRowSchema, sotaFieldsSchema } from "@/lib/sota/columns";

export const linkedPaperSummarySchema = z.object({
  paperId: z.string(),
  paperTitle: z.string(),
  researchId: z.string(),
  researchSlug: z.string(),
});

export type LinkedPaperSummary = z.infer<typeof linkedPaperSummarySchema>;

export const sotaFieldConflictSchema = z.object({
  type: z.literal("sota_field_conflict"),
  paperReferenceId: z.string(),
  columnKey: z.string(),
  latestValue: z.string(),
  latestSotaFields: sotaFieldsSchema,
  updatedAt: z.string(),
  updatedAtMs: z.number().int().nonnegative(),
});

export type SotaFieldConflict = z.infer<typeof sotaFieldConflictSchema>;

export const proposedCellConflictSchema = z.object({
  type: z.literal("proposed_cell_conflict"),
  paperId: z.string(),
  field: z.enum(["label", "cell"]),
  columnKey: z.string().optional(),
  latestValue: z.string(),
  latestProposedRow: proposedRowSchema.nullable(),
  updatedAt: z.string(),
  updatedAtMs: z.number().int().nonnegative(),
});

export type ProposedCellConflict = z.infer<typeof proposedCellConflictSchema>;

export const referenceDeleteBlockedConflictSchema = z.object({
  type: z.literal("reference_delete_blocked"),
  referenceId: z.string(),
  linkedPapers: z.array(linkedPaperSummarySchema),
});

export type ReferenceDeleteBlockedConflict = z.infer<typeof referenceDeleteBlockedConflictSchema>;

export const conflictPayloadSchema = z.discriminatedUnion("type", [
  sotaFieldConflictSchema,
  proposedCellConflictSchema,
  referenceDeleteBlockedConflictSchema,
]);

export type ConflictPayload = z.infer<typeof conflictPayloadSchema>;

export function serializeConflictPayload(payload: ConflictPayload): string {
  return JSON.stringify(conflictPayloadSchema.parse(payload));
}

export function parseConflictPayload(input: unknown): ConflictPayload | null {
  if (typeof input === "string") {
    try {
      const parsed: unknown = JSON.parse(input);
      const result = conflictPayloadSchema.safeParse(parsed);
      return result.success ? result.data : null;
    } catch {
      return null;
    }
  }

  if (input && typeof input === "object") {
    const direct = conflictPayloadSchema.safeParse(input);
    if (direct.success) return direct.data;

    const candidate = input as { cause?: unknown; message?: unknown };
    if (candidate.cause !== undefined) {
      const fromCause = parseConflictPayload(candidate.cause);
      if (fromCause) return fromCause;
    }
    if (typeof candidate.message === "string") {
      return parseConflictPayload(candidate.message);
    }
  }

  return null;
}
