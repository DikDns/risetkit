import { TRPCClientError } from "@trpc/client";
import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/api/root";

export type RouterOutputs = inferRouterOutputs<AppRouter>;

export type LibraryListResult = RouterOutputs["reference"]["listLibrary"];
export type LibraryItem = LibraryListResult["items"][number];
export type FullReference = RouterOutputs["reference"]["get"];
export type MergePreviewResult = RouterOutputs["reference"]["previewMerge"];
export type PushReferenceResult = RouterOutputs["zotero"]["pushReference"];
export type PushConflict412 = Extract<PushReferenceResult, { status: "conflict_412" }>;
export type SyncCollectionResult = RouterOutputs["zotero"]["syncCollection"];
export type RemoteSearchItem = RouterOutputs["zotero"]["searchRemote"]["items"][number];
export type ZoteroCollectionSummary = RouterOutputs["zotero"]["listCollections"]["collections"][number];

export type LibraryFacet = "all" | "modified" | "trashed" | "local_only" | "has_pdf" | "unlinked";

export type AuthorEntry = {
  firstName?: string;
  lastName: string;
  creatorType?: string;
};

export type ReferenceDiffField = {
  key: string;
  label: string;
  localValue: string;
  remoteValue: string;
  changed: boolean;
};

export const LIBRARY_PAGE_SIZE = 50;

export const LIBRARY_FACET_OPTIONS: readonly { value: LibraryFacet; label: string }[] = [
  { value: "all", label: "All" },
  { value: "modified", label: "Modified locally" },
  { value: "trashed", label: "Trashed in Zotero" },
  { value: "local_only", label: "Local only" },
  { value: "has_pdf", label: "Has Local PDF" },
  { value: "unlinked", label: "Unlinked" },
] as const;

export const ITEM_TYPE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "journalArticle", label: "Journal Article" },
  { value: "conferencePaper", label: "Conference Paper" },
  { value: "preprint", label: "Preprint" },
  { value: "book", label: "Book" },
  { value: "bookSection", label: "Book Section" },
  { value: "thesis", label: "Thesis" },
  { value: "report", label: "Report" },
  { value: "webpage", label: "Web Page" },
  { value: "manuscript", label: "Manuscript" },
  { value: "document", label: "Document" },
] as const;

export function formatAuthors(authors: readonly AuthorEntry[], maxVisible = 3): string {
  if (authors.length === 0) return "Unknown author";
  const formatted = authors.map((author) => {
    const last = author.lastName.trim();
    const first = author.firstName?.trim();
    if (!first) return last;
    const initial = first[0]?.toUpperCase();
    return initial ? `${last}, ${initial}.` : last;
  });
  if (formatted.length <= maxVisible) {
    return formatted.join("; ");
  }
  return `${formatted[0]} et al.`;
}

export function serializeAuthorsInput(authors: readonly AuthorEntry[]): string {
  return authors
    .map((author) => {
      const first = author.firstName?.trim();
      return first ? `${author.lastName}, ${first}` : author.lastName;
    })
    .join("; ");
}

export function parseAuthorsInput(raw: string): AuthorEntry[] {
  const parts = raw
    .split(/[;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const parsed: AuthorEntry[] = [];
  for (const part of parts) {
    if (part.includes(",")) {
      const [lastPart, ...firstParts] = part.split(",");
      const lastName = lastPart?.trim() ?? "";
      const firstName = firstParts.join(",").trim();
      if (lastName.length > 0) {
        parsed.push({
          lastName,
          ...(firstName.length > 0 ? { firstName } : {}),
          creatorType: "author",
        });
      }
    } else {
      const tokens = part.split(/\s+/).filter(Boolean);
      if (tokens.length === 1) {
        parsed.push({ lastName: tokens[0]!, creatorType: "author" });
      } else if (tokens.length > 1) {
        const lastName = tokens[tokens.length - 1]!;
        const firstName = tokens.slice(0, -1).join(" ");
        parsed.push({ firstName, lastName, creatorType: "author" });
      }
    }
  }
  return parsed;
}

export function serializeTagsInput(tags: readonly string[]): string {
  return tags.join(", ");
}

export function parseTagsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function formatItemTypeLabel(itemType: string): string {
  const match = ITEM_TYPE_OPTIONS.find((option) => option.value === itemType);
  if (match) return match.label;
  return itemType
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (char) => char.toUpperCase());
}

export function getTrpcErrorCode(error: unknown): string | null {
  if (error instanceof TRPCClientError) {
    const data = error.data as { code?: unknown } | undefined;
    if (typeof data?.code === "string") return data.code;
  }
  return null;
}

export function extractErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (error instanceof TRPCClientError && error.message) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function isConflictError(error: unknown): boolean {
  return getTrpcErrorCode(error) === "CONFLICT";
}

export function isRateLimitError(error: unknown): boolean {
  return getTrpcErrorCode(error) === "TOO_MANY_REQUESTS";
}

export function isTimeoutError(error: unknown): boolean {
  return getTrpcErrorCode(error) === "TIMEOUT";
}

export function extractRetryAfterSeconds(error: unknown, fallback = 15): number {
  const message = extractErrorMessage(error, "");
  const match = /(\d+)\s*s(?:ec(?:ond)?s?)?/i.exec(message);
  if (match?.[1]) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function normalizeDisplay(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const text = String(value).trim();
  return text.length > 0 ? text : "—";
}

export function computeReferenceDiffFields(
  local: PushConflict412["localReference"],
  remote: NonNullable<PushConflict412["remoteItem"]>,
): ReferenceDiffField[] {
  const rows: Array<{ key: string; label: string; localValue: string; remoteValue: string }> = [
    {
      key: "title",
      label: "Title",
      localValue: normalizeDisplay(local.title),
      remoteValue: normalizeDisplay(remote.title),
    },
    {
      key: "authors",
      label: "Authors",
      localValue: normalizeDisplay(serializeAuthorsInput(local.authors)),
      remoteValue: normalizeDisplay(serializeAuthorsInput(remote.authors)),
    },
    {
      key: "year",
      label: "Year",
      localValue: normalizeDisplay(local.year),
      remoteValue: normalizeDisplay(remote.year),
    },
    {
      key: "itemType",
      label: "Item Type",
      localValue: formatItemTypeLabel(local.itemType),
      remoteValue: formatItemTypeLabel(remote.itemType),
    },
    {
      key: "venue",
      label: "Venue",
      localValue: normalizeDisplay(local.venue),
      remoteValue: normalizeDisplay(remote.venue),
    },
    {
      key: "volume",
      label: "Volume / Issue / Pages",
      localValue: normalizeDisplay(
        [local.volume && `Vol. ${local.volume}`, local.issue && `No. ${local.issue}`, local.pages && `pp. ${local.pages}`]
          .filter(Boolean)
          .join(", "),
      ),
      remoteValue: normalizeDisplay(
        [remote.volume && `Vol. ${remote.volume}`, remote.issue && `No. ${remote.issue}`, remote.pages && `pp. ${remote.pages}`]
          .filter(Boolean)
          .join(", "),
      ),
    },
    {
      key: "doi",
      label: "DOI",
      localValue: normalizeDisplay(local.doi),
      remoteValue: normalizeDisplay(remote.doi),
    },
    {
      key: "url",
      label: "URL",
      localValue: normalizeDisplay(local.url),
      remoteValue: normalizeDisplay(remote.url),
    },
    {
      key: "tags",
      label: "Tags",
      localValue: normalizeDisplay(local.tags.join(", ")),
      remoteValue: normalizeDisplay(remote.tags.join(", ")),
    },
    {
      key: "abstract",
      label: "Abstract",
      localValue: normalizeDisplay(local.abstract),
      remoteValue: normalizeDisplay(remote.abstract),
    },
  ];

  return rows.map((row) => ({
    ...row,
    changed: row.localValue !== row.remoteValue,
  }));
}
