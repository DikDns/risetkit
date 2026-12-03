import type { StatusPillProps } from "@/components/ui/status-pill";
import type { api } from "@/trpc/client";

export type PaperDetail = Awaited<ReturnType<typeof api.paper.get.query>>;
export type PaperRefItem = Awaited<ReturnType<typeof api.reference.listForPaper.query>>[number];
export type LibraryRefItem = Awaited<ReturnType<typeof api.reference.listLibrary.query>>["items"][number];
export type ZoteroStatusData = Awaited<ReturnType<typeof api.zotero.status.query>>;

export type ReadStatus = PaperRefItem["readStatus"];
export type VerificationStatus = PaperRefItem["verificationStatus"];
export type SotaFilter = "all" | "in_sota" | "not_in_sota";

export type DrawerFocusTarget = "meta" | "cited" | "relevance" | `sota:${string}` | null;

export const READ_STATUSES: readonly ReadStatus[] = ["unread", "reading", "read"];

export const READ_STATUS_LABELS: Record<ReadStatus, string> = {
  unread: "Unread",
  reading: "Reading",
  read: "Read",
};

export const READ_STATUS_VARIANTS: Record<ReadStatus, NonNullable<StatusPillProps["variant"]>> = {
  unread: "neutral",
  reading: "pending",
  read: "done",
};

export const VERIFICATION_STATUSES: readonly VerificationStatus[] = ["unverified", "verified"];

export const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  unverified: "Unverified",
  verified: "Verified",
};

export const VERIFICATION_VARIANTS: Record<
  VerificationStatus,
  NonNullable<StatusPillProps["variant"]>
> = {
  unverified: "neutral",
  verified: "done",
};

export type Author = {
  firstName?: string;
  lastName: string;
  creatorType?: string;
};

export function formatCitation(
  authors: readonly Author[],
  year: number | null | undefined,
  fallbackTitle: string,
): string {
  const yearPart = year ? ` (${year})` : "";
  if (authors.length === 0) {
    const shortTitle =
      fallbackTitle.length > 36 ? `${fallbackTitle.slice(0, 35).trimEnd()}…` : fallbackTitle;
    return `${shortTitle}${yearPart}`;
  }
  const first = authors[0]?.lastName?.trim() || "Unknown";
  if (authors.length === 1) {
    return `${first}${yearPart}`;
  }
  if (authors.length === 2) {
    const second = authors[1]?.lastName?.trim() || "Unknown";
    return `${first} & ${second}${yearPart}`;
  }
  return `${first} et al.${yearPart}`;
}

export function formatAuthorsList(authors: readonly Author[]): string {
  if (authors.length === 0) return "Unknown author";
  const formatted = authors.map((author) =>
    author.firstName ? `${author.firstName} ${author.lastName}` : author.lastName,
  );
  if (formatted.length <= 3) return formatted.join(", ");
  return `${formatted.slice(0, 3).join(", ")} +${formatted.length - 3}`;
}

export function formatTimestamp(value: Date | string | null | undefined): string {
  if (!value) return "Never";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function nextReadStatus(current: ReadStatus): ReadStatus {
  if (current === "unread") return "reading";
  if (current === "reading") return "read";
  return "unread";
}

export function nextVerificationStatus(current: VerificationStatus): VerificationStatus {
  return current === "verified" ? "unverified" : "verified";
}

export function toUpdatedAtMs(value: Date | string | number): number {
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  return Date.parse(value);
}
