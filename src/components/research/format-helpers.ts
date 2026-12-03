import type { StatusPillProps } from "@/components/ui/status-pill";

export type ResearchStatus = "active" | "deferred" | "completed" | "archived";
export type ActionStatus = "open" | "in_progress" | "done";

export const RESEARCH_STATUS_LABELS: Record<ResearchStatus, string> = {
  active: "Active",
  deferred: "Deferred",
  completed: "Completed",
  archived: "Archived",
};

export const RESEARCH_STATUS_VARIANTS: Record<ResearchStatus, NonNullable<StatusPillProps["variant"]>> = {
  active: "done",
  deferred: "pending",
  completed: "accent",
  archived: "neutral",
};

export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
};

export const ACTION_STATUS_VARIANTS: Record<ActionStatus, NonNullable<StatusPillProps["variant"]>> = {
  open: "neutral",
  in_progress: "pending",
  done: "done",
};

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugifyTitle(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function getLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isActionOverdue(
  dueDate: string | null | undefined,
  status: ActionStatus,
  todayIso: string = getLocalIsoDate(),
): boolean {
  if (!dueDate || status === "done") return false;
  return dueDate < todayIso;
}

export function nextActionStatus(current: ActionStatus): ActionStatus {
  if (current === "open") return "in_progress";
  if (current === "in_progress") return "done";
  return "open";
}

export function formatCountLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function extractErrorMessage(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
