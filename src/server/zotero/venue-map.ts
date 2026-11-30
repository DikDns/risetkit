import type {
  LocalReferenceForPush,
  MappedZoteroReference,
  ZoteroAuthor,
  ZoteroCreator,
  ZoteroItem,
  ZoteroItemData,
} from "@/server/zotero/types";

export const VENUE_FIELD_BY_ITEM_TYPE: Readonly<Record<string, string>> = {
  journalArticle: "publicationTitle",
  magazineArticle: "publicationTitle",
  newspaperArticle: "publicationTitle",
  conferencePaper: "proceedingsTitle",
  bookSection: "bookTitle",
  book: "publisher",
  thesis: "university",
  report: "institution",
  preprint: "repository",
  dataset: "repository",
  webpage: "websiteTitle",
  blogPost: "blogTitle",
  forumPost: "forumTitle",
  encyclopediaArticle: "encyclopediaTitle",
  dictionaryEntry: "dictionaryTitle",
  presentation: "meetingName",
  document: "publisher",
  standard: "publisher",
  computerProgram: "company",
};

const VENUE_READ_FALLBACK_FIELDS = [
  "proceedingsTitle",
  "conferenceName",
  "publicationTitle",
  "bookTitle",
  "repository",
  "university",
  "institution",
  "publisher",
  "websiteTitle",
  "meetingName",
  "blogTitle",
  "forumTitle",
  "encyclopediaTitle",
  "dictionaryTitle",
  "company",
] as const;

const NON_BIBLIOGRAPHIC_ITEM_TYPES = new Set(["attachment", "note", "annotation"]);

const DOI_SUPPORTED_TYPES = new Set([
  "journalArticle",
  "conferencePaper",
  "preprint",
  "dataset",
  "standard",
  "report",
  "book",
  "bookSection",
]);

const VOLUME_SUPPORTED_TYPES = new Set([
  "journalArticle",
  "magazineArticle",
  "conferencePaper",
  "book",
  "bookSection",
  "encyclopediaArticle",
  "dictionaryEntry",
]);

const ISSUE_SUPPORTED_TYPES = new Set(["journalArticle", "magazineArticle"]);

const PAGES_SUPPORTED_TYPES = new Set([
  "journalArticle",
  "magazineArticle",
  "newspaperArticle",
  "conferencePaper",
  "bookSection",
  "report",
  "encyclopediaArticle",
  "dictionaryEntry",
]);

const DOI_PREFIX_PATTERN = /^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\.org\/|doi:\s*)/i;
const YEAR_PATTERN = /\b(1\d{3}|2\d{3})\b/;

export function isBibliographicZoteroItem(itemType: string | undefined): boolean {
  return Boolean(itemType && !NON_BIBLIOGRAPHIC_ITEM_TYPES.has(itemType));
}

export function getZoteroVenueField(itemType: string): string | null {
  return VENUE_FIELD_BY_ITEM_TYPE[itemType] ?? null;
}

export function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeDoi(value: string | null | undefined): string | null {
  const trimmed = normalizeOptionalString(value);
  if (!trimmed) return null;
  const stripped = trimmed.replace(DOI_PREFIX_PATTERN, "").trim().toLowerCase();
  return stripped.length > 0 ? stripped : null;
}

export function extractYear(dateValue: string | null | undefined): number | null {
  if (!dateValue) return null;
  const match = YEAR_PATTERN.exec(dateValue);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function buildSafeZoteroDate(
  existingDate: string | undefined,
  nextYear: number | null,
): string | undefined {
  if (nextYear === null) {
    if (existingDate === undefined) return undefined;
    return extractYear(existingDate) === null ? existingDate : "";
  }
  if (existingDate !== undefined && extractYear(existingDate) === nextYear) {
    return existingDate;
  }
  return String(nextYear);
}

export function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function extractVenue(data: ZoteroItemData): string | null {
  const mappedField = getZoteroVenueField(data.itemType);
  if (mappedField) {
    const primary = data[mappedField];
    if (typeof primary === "string" && primary.trim().length > 0) {
      return primary.trim();
    }
  }
  for (const field of VENUE_READ_FALLBACK_FIELDS) {
    const candidate = data[field];
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

function mapCreatorsToAuthors(creators: ZoteroCreator[] | undefined): ZoteroAuthor[] {
  if (!Array.isArray(creators)) return [];
  const authors: ZoteroAuthor[] = [];
  for (const creator of creators) {
    const lastName = normalizeOptionalString(creator.lastName ?? creator.name);
    if (!lastName) continue;
    const firstName = normalizeOptionalString(creator.firstName);
    const creatorType = normalizeOptionalString(creator.creatorType);
    authors.push({
      ...(firstName ? { firstName } : {}),
      lastName,
      ...(creatorType ? { creatorType } : {}),
    });
  }
  return authors;
}

function mapAuthorsToCreators(authors: ZoteroAuthor[]): ZoteroCreator[] {
  return authors
    .filter((author) => author.lastName.trim().length > 0)
    .map((author) => {
      const creatorType = author.creatorType?.trim() || "author";
      const firstName = author.firstName?.trim();
      if (firstName) {
        return { creatorType, firstName, lastName: author.lastName.trim() };
      }
      return { creatorType, lastName: author.lastName.trim(), firstName: "" };
    });
}

export function mapZoteroItemToReference(item: ZoteroItem): MappedZoteroReference {
  const data = item.data;
  const tags = dedupeStrings((data.tags ?? []).map((entry) => entry.tag));
  const collections = dedupeStrings(data.collections ?? []);

  return {
    zoteroKey: item.key,
    zoteroUrl: normalizeOptionalString(item.links?.alternate?.href),
    zoteroVersion: item.version ?? data.version ?? 0,
    zoteroCollectionKeys: collections,
    itemType: normalizeOptionalString(data.itemType) ?? "journalArticle",
    title: normalizeOptionalString(data.title) ?? "(Untitled)",
    authors: mapCreatorsToAuthors(data.creators),
    year: extractYear(data.date),
    venue: extractVenue(data),
    volume: normalizeOptionalString(data.volume),
    issue: normalizeOptionalString(data.issue),
    pages: normalizeOptionalString(data.pages),
    doi: normalizeDoi(data.DOI),
    url: normalizeOptionalString(data.url),
    abstract: normalizeOptionalString(data.abstractNote),
    tags,
    zoteroDeleted: Boolean(data.deleted),
  };
}

function supportsField(
  itemType: string,
  field: string,
  supportedTypes: ReadonlySet<string>,
  existingRemoteData?: ZoteroItemData,
): boolean {
  return supportedTypes.has(itemType) || (existingRemoteData !== undefined && field in existingRemoteData);
}

export function buildZoteroItemPayload(
  reference: Pick<
    LocalReferenceForPush,
    | "itemType"
    | "title"
    | "authors"
    | "year"
    | "venue"
    | "volume"
    | "issue"
    | "pages"
    | "doi"
    | "url"
    | "abstract"
    | "tags"
    | "zoteroCollectionKeys"
  >,
  options?: {
    existingRemoteData?: ZoteroItemData;
    collectionKeys?: string[];
    tags?: string[];
    includeItemType?: boolean;
  },
): Record<string, unknown> {
  const itemType = reference.itemType || "journalArticle";
  const existing = options?.existingRemoteData;
  const payload: Record<string, unknown> = {
    title: reference.title,
    creators: mapAuthorsToCreators(reference.authors),
    abstractNote: reference.abstract ?? "",
    url: reference.url ?? "",
    tags: dedupeStrings(options?.tags ?? reference.tags).map((tag) => ({ tag })),
    collections: dedupeStrings(options?.collectionKeys ?? reference.zoteroCollectionKeys),
  };

  if (options?.includeItemType) {
    payload.itemType = itemType;
  }

  const safeDate = buildSafeZoteroDate(existing?.date, reference.year);
  if (safeDate !== undefined) {
    payload.date = safeDate;
  }

  const venueField = getZoteroVenueField(itemType);
  if (venueField && (reference.venue !== null || (existing && venueField in existing))) {
    payload[venueField] = reference.venue ?? "";
  }

  if (supportsField(itemType, "DOI", DOI_SUPPORTED_TYPES, existing)) {
    payload.DOI = normalizeDoi(reference.doi) ?? "";
  }
  if (supportsField(itemType, "volume", VOLUME_SUPPORTED_TYPES, existing)) {
    payload.volume = reference.volume ?? "";
  }
  if (supportsField(itemType, "issue", ISSUE_SUPPORTED_TYPES, existing)) {
    payload.issue = reference.issue ?? "";
  }
  if (supportsField(itemType, "pages", PAGES_SUPPORTED_TYPES, existing)) {
    payload.pages = reference.pages ?? "";
  }

  return payload;
}

export function buildZoteroCreatePayload(
  reference: Pick<
    LocalReferenceForPush,
    | "itemType"
    | "title"
    | "authors"
    | "year"
    | "venue"
    | "volume"
    | "issue"
    | "pages"
    | "doi"
    | "url"
    | "abstract"
    | "tags"
    | "zoteroCollectionKeys"
  >,
  options?: { collectionKeys?: string[]; tags?: string[] },
): Record<string, unknown> {
  return buildZoteroItemPayload(reference, { ...options, includeItemType: true });
}

export function buildZoteroPatchPayload(
  reference: Pick<
    LocalReferenceForPush,
    | "itemType"
    | "title"
    | "authors"
    | "year"
    | "venue"
    | "volume"
    | "issue"
    | "pages"
    | "doi"
    | "url"
    | "abstract"
    | "tags"
    | "zoteroCollectionKeys"
  >,
  options?: { existingRemoteData?: ZoteroItemData; collectionKeys?: string[]; tags?: string[] },
): Record<string, unknown> {
  return buildZoteroItemPayload(reference, { ...options, includeItemType: false });
}
