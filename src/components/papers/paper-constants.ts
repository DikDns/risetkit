import type { StatusPillProps } from "@/components/ui/status-pill";

export const PAPER_TYPES = [
  "thesis",
  "proposal",
  "journal_article",
  "conference_paper",
  "presentation",
  "other",
] as const;

export type PaperType = (typeof PAPER_TYPES)[number];

export const PAPER_STATUSES = [
  "draft",
  "review",
  "submitted",
  "published",
  "archived",
] as const;

export type PaperStatus = (typeof PAPER_STATUSES)[number];

export const PAPER_TYPE_LABELS: Record<PaperType, string> = {
  thesis: "Thesis",
  proposal: "Proposal",
  journal_article: "Journal Article",
  conference_paper: "Conference Paper",
  presentation: "Presentation",
  other: "Other",
};

export const PAPER_STATUS_LABELS: Record<PaperStatus, string> = {
  draft: "Draft",
  review: "In Review",
  submitted: "Submitted",
  published: "Published",
  archived: "Archived",
};

export const PAPER_STATUS_VARIANTS: Record<PaperStatus, NonNullable<StatusPillProps["variant"]>> = {
  draft: "neutral",
  review: "pending",
  submitted: "accent",
  published: "done",
  archived: "neutral",
};

export const SELECT_FIELD_CLASS =
  "h-8 rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px]/[1.45] text-text-primary transition-colors duration-150 focus-visible:border-accent-primary disabled:cursor-not-allowed disabled:opacity-50";

export function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}
