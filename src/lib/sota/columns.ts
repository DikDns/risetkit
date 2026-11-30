import { z } from "zod";
import {
  DEFAULT_SOTA_COLUMNS,
  sotaColumnKeySchema,
  sotaColumnSchema,
  type SotaColumn,
} from "@/lib/sota/defaults";

export { DEFAULT_SOTA_COLUMNS, sotaColumnKeySchema, sotaColumnSchema, type SotaColumn };

export const DEFAULT_PROPOSED_ROW_LABEL = "Proposed Research";

export const sotaColumnLabelSchema = z.string().trim().min(1, "Column label is required.").max(80);

export const sotaColumnInputSchema = z.object({
  key: sotaColumnKeySchema,
  label: sotaColumnLabelSchema,
  hidden: z.boolean().optional(),
});

export const sotaColumnsInputSchema = z
  .array(sotaColumnInputSchema)
  .min(1, "At least one SOTA column is required.")
  .superRefine((columns, ctx) => {
    const seen = new Set<string>();
    for (let index = 0; index < columns.length; index += 1) {
      const column = columns[index];
      if (!column) continue;
      if (seen.has(column.key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "key"],
          message: `Duplicate SOTA column key "${column.key}".`,
        });
      }
      seen.add(column.key);
    }

    if (!columns.some((column) => !column.hidden)) {
      ctx.addIssue({
        code: "custom",
        message: "At least one SOTA column must remain visible.",
      });
    }
  });

export const proposedRowSchema = z.object({
  label: z.string(),
  cells: z.record(z.string(), z.string()),
});

export type ProposedRow = z.infer<typeof proposedRowSchema>;

export const sotaFieldsSchema = z.record(z.string(), z.string());

export type SotaFields = z.infer<typeof sotaFieldsSchema>;

export function normalizeSotaColumn(column: SotaColumn): SotaColumn {
  const label = column.label.trim();
  return column.hidden ? { key: column.key, label, hidden: true } : { key: column.key, label };
}

export function normalizeSotaColumns(columns: readonly SotaColumn[]): SotaColumn[] {
  return columns.map(normalizeSotaColumn);
}

export function getVisibleSotaColumns(columns: readonly SotaColumn[]): SotaColumn[] {
  return columns.filter((column) => !column.hidden);
}

export function getHiddenSotaColumns(columns: readonly SotaColumn[]): SotaColumn[] {
  return columns.filter((column) => Boolean(column.hidden));
}

export function hasVisibleSotaColumn(columns: readonly SotaColumn[]): boolean {
  return columns.some((column) => !column.hidden);
}

export function hideSotaColumn(columns: readonly SotaColumn[], key: string): SotaColumn[] {
  const target = columns.find((column) => column.key === key);
  if (!target) {
    throw new Error(`Unknown SOTA column "${key}".`);
  }
  if (target.hidden) {
    return normalizeSotaColumns(columns);
  }
  const next = columns.map((column) =>
    column.key === key ? { key: column.key, label: column.label.trim(), hidden: true } : normalizeSotaColumn(column),
  );
  if (!hasVisibleSotaColumn(next)) {
    throw new Error("At least one SOTA column must remain visible.");
  }
  return next;
}

export function restoreSotaColumn(columns: readonly SotaColumn[], key: string): SotaColumn[] {
  const target = columns.find((column) => column.key === key);
  if (!target) {
    throw new Error(`Unknown SOTA column "${key}".`);
  }
  return columns.map((column) =>
    column.key === key ? { key: column.key, label: column.label.trim() } : normalizeSotaColumn(column),
  );
}

export function addSotaColumn(
  columns: readonly SotaColumn[],
  addition: { key: string; label: string },
): SotaColumn[] {
  const key = sotaColumnKeySchema.parse(addition.key);
  const label = sotaColumnLabelSchema.parse(addition.label);
  if (columns.some((column) => column.key === key)) {
    throw new Error(`SOTA column "${key}" already exists.`);
  }
  return [...normalizeSotaColumns(columns), { key, label }];
}

export function renameSotaColumn(columns: readonly SotaColumn[], key: string, label: string): SotaColumn[] {
  const nextLabel = sotaColumnLabelSchema.parse(label);
  if (!columns.some((column) => column.key === key)) {
    throw new Error(`Unknown SOTA column "${key}".`);
  }
  return columns.map((column) =>
    column.key === key
      ? normalizeSotaColumn({ ...column, label: nextLabel })
      : normalizeSotaColumn(column),
  );
}

export function reorderSotaColumns(
  columns: readonly SotaColumn[],
  orderedKeys: readonly string[],
): SotaColumn[] {
  if (orderedKeys.length !== columns.length || new Set(orderedKeys).size !== columns.length) {
    throw new Error("Ordered column keys must match all existing columns without duplicates.");
  }
  const byKey = new Map(columns.map((column) => [column.key, normalizeSotaColumn(column)]));
  return orderedKeys.map((key) => {
    const column = byKey.get(key);
    if (!column) {
      throw new Error(`Unknown SOTA column "${key}".`);
    }
    return column;
  });
}

function toStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") {
      result[key] = value;
    }
  }
  return result;
}

export function normalizeSotaFields(raw: unknown): SotaFields {
  return toStringRecord(raw);
}

export function normalizeProposedRow(raw: unknown): ProposedRow | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const label = typeof record.label === "string" ? record.label : DEFAULT_PROPOSED_ROW_LABEL;
  const cells = record.cells !== undefined ? toStringRecord(record.cells) : toStringRecord(record.values);
  return { label, cells };
}
