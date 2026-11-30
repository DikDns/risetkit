import { z } from "zod";

export const ARTIFACT_TYPES = [
  "drawio",
  "cloud_doc",
  "slides",
  "pdf_folder",
  "repo",
  "link",
  "other",
] as const;

export type ArtifactType = (typeof ARTIFACT_TYPES)[number];

export const ARTIFACT_TYPE_LABELS: Record<ArtifactType, string> = {
  drawio: "draw.io",
  cloud_doc: "Cloud Doc",
  slides: "Slides",
  pdf_folder: "PDF Folder",
  repo: "Repo",
  link: "Link",
  other: "Other",
};

const DANGEROUS_SCHEME_PATTERN = /^(?:javascript|data|vbscript):/i;
const HTTP_URL_PATTERN = /^https?:\/\//i;
const ARTIFACT_ID_MAX_LENGTH = 64;
const ARTIFACT_LABEL_MAX_LENGTH = 160;
const ARTIFACT_URL_OR_PATH_MAX_LENGTH = 2048;
const ARTIFACT_NOTES_MAX_LENGTH = 500;

export function normalizeOptionalString(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isSafeUrlOrPath(value: string): boolean {
  const sanitized = value.replace(/[\u0000-\u001F\u007F\s]+/g, "");
  return sanitized.length > 0 && !DANGEROUS_SCHEME_PATTERN.test(sanitized);
}

export function isHttpUrl(value: string): boolean {
  return HTTP_URL_PATTERN.test(value.trim());
}

export const artifactTypeSchema = z.enum(ARTIFACT_TYPES);

const artifactNotesSchema = z
  .string()
  .max(ARTIFACT_NOTES_MAX_LENGTH)
  .nullable()
  .optional()
  .transform((value) => normalizeOptionalString(value));

const artifactUrlOrPathSchema = z
  .string()
  .trim()
  .min(1, "URL or path is required.")
  .max(ARTIFACT_URL_OR_PATH_MAX_LENGTH)
  .refine(isSafeUrlOrPath, "Unsafe URL scheme is not allowed.");

export const artifactSchema = z.object({
  id: z.string().trim().min(1).max(ARTIFACT_ID_MAX_LENGTH),
  label: z.string().trim().min(1, "Label is required.").max(ARTIFACT_LABEL_MAX_LENGTH),
  type: artifactTypeSchema,
  urlOrPath: artifactUrlOrPathSchema,
  notes: artifactNotesSchema,
});

export const artifactInputSchema = z.object({
  id: z.string().trim().min(1).max(ARTIFACT_ID_MAX_LENGTH).optional(),
  label: z.string().trim().min(1, "Label is required.").max(ARTIFACT_LABEL_MAX_LENGTH),
  type: artifactTypeSchema,
  urlOrPath: artifactUrlOrPathSchema,
  notes: artifactNotesSchema,
});

export type Artifact = z.infer<typeof artifactSchema>;
export type ArtifactInput = z.input<typeof artifactInputSchema>;
export type ParsedArtifactInput = z.output<typeof artifactInputSchema>;

const artifactListSchema = z.array(artifactSchema);

export function parseArtifacts(raw: unknown): Artifact[] {
  if (raw === null || raw === undefined) return [];
  return artifactListSchema.parse(raw);
}

export function upsertArtifactInList(
  artifacts: readonly Artifact[],
  input: ParsedArtifactInput,
  createId: () => string = () => crypto.randomUUID(),
): { artifacts: Artifact[]; artifact: Artifact } {
  const id = input.id ?? createId();
  const artifact: Artifact = {
    id,
    label: input.label,
    type: input.type,
    urlOrPath: input.urlOrPath,
    notes: input.notes,
  };

  const existingIndex = artifacts.findIndex((item) => item.id === id);
  if (existingIndex === -1) {
    return { artifacts: [...artifacts, artifact], artifact };
  }

  const next = [...artifacts];
  next[existingIndex] = artifact;
  return { artifacts: next, artifact };
}

export function removeArtifactFromList(
  artifacts: readonly Artifact[],
  artifactId: string,
): { artifacts: Artifact[]; removed: boolean } {
  const next = artifacts.filter((item) => item.id !== artifactId);
  return { artifacts: next, removed: next.length !== artifacts.length };
}

export function filterArtifactsByType(
  artifacts: readonly Artifact[],
  type: ArtifactType | "all",
): Artifact[] {
  if (type === "all") return [...artifacts];
  return artifacts.filter((item) => item.type === type);
}
