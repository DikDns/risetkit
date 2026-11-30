import { z } from "zod";

export const sotaColumnKeySchema = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);

export const sotaColumnSchema = z.object({
  key: sotaColumnKeySchema,
  label: z.string(),
  hidden: z.boolean().optional(),
});

export type SotaColumn = z.infer<typeof sotaColumnSchema>;

export const DEFAULT_SOTA_COLUMNS: SotaColumn[] = [
  { key: "method", label: "Method" },
  { key: "dataset", label: "Dataset / Object" },
  { key: "results", label: "Key Results" },
  { key: "gap", label: "Gap / Limitation" },
  { key: "derivation", label: "Positioning / Derivation" },
];
