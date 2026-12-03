"use client";

import { Calendar, Eye, EyeOff, Pencil, Plus, Terminal, Trash2 } from "lucide-react";
import { useId, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  ACTION_STATUS_LABELS,
  ACTION_STATUS_VARIANTS,
  extractErrorMessage,
  getLocalIsoDate,
  isActionOverdue,
  nextActionStatus,
  type ActionStatus,
} from "@/components/research/format-helpers";
import type { AdvisingActionCounts, AdvisingActionItem } from "@/components/research/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

const ACTION_STATUSES: readonly ActionStatus[] = ["open", "in_progress", "done"];

export type AdvisingActionBarProps = {
  researchId: string;
  actions: readonly AdvisingActionItem[];
  counts: AdvisingActionCounts;
  onRefresh: () => Promise<void>;
};

export function AdvisingActionBar({
  researchId,
  actions,
  counts,
  onRefresh,
}: AdvisingActionBarProps) {
  const quickTitleId = useId();
  const quickDueId = useId();
  const editTitleId = useId();
  const editDueId = useId();
  const editStatusId = useId();

  const [showDone, setShowDone] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickDueDate, setQuickDueDate] = useState("");
  const [adding, setAdding] = useState(false);
  const [cyclingId, setCyclingId] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<AdvisingActionItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editStatus, setEditStatus] = useState<ActionStatus>("open");
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdvisingActionItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const todayIso = getLocalIsoDate();

  const visibleActions = useMemo(
    () => (showDone ? actions : actions.filter((item) => item.status !== "done")),
    [actions, showDone],
  );

  async function handleQuickAdd(event: FormEvent) {
    event.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed || adding) return;

    setAdding(true);
    try {
      await api.advising.createAction.mutate({
        researchId,
        title: trimmed,
        status: "open",
        dueDate: quickDueDate || null,
      });
      setQuickTitle("");
      setQuickDueDate("");
      await onRefresh();
      toast.success("Action item added");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not add action item."));
    } finally {
      setAdding(false);
    }
  }

  async function handleCycleStatus(item: AdvisingActionItem) {
    if (cyclingId === item.id) return;
    const previousStatus = item.status;
    const targetStatus = nextActionStatus(previousStatus);

    setCyclingId(item.id);
    try {
      await api.advising.updateActionStatus.mutate({
        id: item.id,
        status: targetStatus,
      });
      await onRefresh();

      if (targetStatus === "done" && !showDone) {
        toast.success(`Marked "${item.title}" as Done`, {
          duration: 4_000,
          action: {
            label: "Undo",
            onClick: () => {
              void api.advising.updateActionStatus
                .mutate({ id: item.id, status: previousStatus })
                .then(() => onRefresh())
                .catch((err) => {
                  toast.error(extractErrorMessage(err, "Could not undo status change."));
                });
            },
          },
        });
      }
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update action status."));
    } finally {
      setCyclingId(null);
    }
  }

  function openEditModal(item: AdvisingActionItem) {
    setEditTarget(item);
    setEditTitle(item.title);
    setEditDueDate(item.dueDate ?? "");
    setEditStatus(item.status);
  }

  async function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editTarget || savingEdit) return;
    const trimmed = editTitle.trim();
    if (!trimmed) {
      toast.error("Action title is required.");
      return;
    }

    setSavingEdit(true);
    try {
      await api.advising.updateAction.mutate({
        id: editTarget.id,
        title: trimmed,
        dueDate: editDueDate || null,
        status: editStatus,
      });
      setEditTarget(null);
      await onRefresh();
      toast.success("Action item updated");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update action item."));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.advising.deleteAction.mutate({ id: deleteTarget.id });
      setDeleteTarget(null);
      await onRefresh();
      toast.success("Action item deleted");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not delete action item."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section
      aria-labelledby="advising-actions-heading"
      className="rounded-md border border-border-hairline bg-bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="advising-actions-heading"
            className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary"
          >
            Action Items
          </h2>
          <span className="font-mono text-[11px] text-text-muted">
            {counts.open} open · {counts.inProgress} in progress
          </span>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowDone((prev) => !prev)}
          aria-pressed={showDone}
        >
          {showDone ? (
            <EyeOff size={13} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Eye size={13} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>
            {showDone ? `Hide done (${counts.done})` : `Show done (${counts.done})`}
          </span>
        </Button>
      </div>

      <form
        onSubmit={(event) => void handleQuickAdd(event)}
        className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <label htmlFor={quickTitleId} className="sr-only">
          Add action item
        </label>
        <Input
          id={quickTitleId}
          value={quickTitle}
          onChange={(event) => setQuickTitle(event.target.value)}
          placeholder="Add action item…"
          maxLength={300}
          disabled={adding}
          className="flex-1"
        />
        <div className="flex items-center gap-2">
          <label htmlFor={quickDueId} className="sr-only">
            Due date
          </label>
          <Input
            id={quickDueId}
            type="date"
            mono
            value={quickDueDate}
            onChange={(event) => setQuickDueDate(event.target.value)}
            disabled={adding}
            className="w-full sm:w-40"
          />
          <Button type="submit" variant="secondary" size="md" disabled={adding || !quickTitle.trim()}>
            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{adding ? "Adding…" : "Add"}</span>
          </Button>
        </div>
      </form>

      {visibleActions.length === 0 ? (
        <p className="mt-3 rounded-md border border-dashed border-border-hairline bg-bg-canvas px-3 py-4 text-center text-[12px] text-text-muted">
          {counts.done > 0 && !showDone
            ? "All action items for this research are complete."
            : "No action items yet. Add one above or attach items inside an advising note."}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border-hairline rounded-md border border-border-hairline bg-bg-canvas">
          {visibleActions.map((item) => {
            const overdue = isActionOverdue(item.dueDate, item.status, todayIso);
            const isDone = item.status === "done";
            return (
              <li
                key={item.id}
                className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
                  <button
                    type="button"
                    disabled={cyclingId === item.id}
                    onClick={() => void handleCycleStatus(item)}
                    title="Click to cycle status: Open → In progress → Done"
                    className="shrink-0 rounded-[12px] transition-opacity hover:opacity-85 disabled:opacity-50"
                  >
                    <StatusPill variant={ACTION_STATUS_VARIANTS[item.status]}>
                      {ACTION_STATUS_LABELS[item.status]}
                    </StatusPill>
                  </button>

                  <span
                    className={cn(
                      "min-w-0 flex-1 text-[13px]/[1.35]",
                      isDone ? "text-text-muted line-through" : "text-text-primary",
                    )}
                  >
                    {item.title}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                  {item.note ? (
                    <span
                      title={item.note.title}
                      className="rounded border border-border-hairline bg-bg-surface px-1.5 py-0.5 font-mono text-[10px] text-text-muted"
                    >
                      {item.note.sessionDate}
                    </span>
                  ) : (
                    <span className="rounded border border-border-hairline bg-bg-surface px-1.5 py-0.5 text-[10px] text-text-muted">
                      Standalone
                    </span>
                  )}

                  {item.createdVia === "api_token" && (
                    <span className="inline-flex items-center gap-1 rounded border border-border-hairline bg-bg-surface px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                      <Terminal size={10} strokeWidth={1.75} aria-hidden="true" />
                      <span>Added via CLI ({item.actorLabel ?? "token"})</span>
                    </span>
                  )}

                  {item.dueDate && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]",
                        overdue
                          ? "border-status-danger-border bg-status-danger-fill text-status-danger-text"
                          : "border-border-hairline bg-bg-surface text-text-muted",
                      )}
                    >
                      <Calendar size={10} strokeWidth={1.75} aria-hidden="true" />
                      <span>
                        {overdue ? `Overdue · ${item.dueDate}` : item.dueDate}
                      </span>
                    </span>
                  )}

                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`Edit action ${item.title}`}
                    title="Edit action item"
                    onClick={() => openEditModal(item)}
                  >
                    <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label={`Delete action ${item.title}`}
                    title="Delete action item"
                    onClick={() => setDeleteTarget(item)}
                  >
                    <Trash2 size={12} strokeWidth={1.75} className="text-status-danger-text" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={editTarget !== null} onOpenChange={(open) => !savingEdit && !open && setEditTarget(null)}>
        <DialogContent size="sm" showCloseButton={!savingEdit}>
          <form onSubmit={(event) => void handleSaveEdit(event)}>
            <DialogHeader>
              <DialogTitle>Edit action item</DialogTitle>
            </DialogHeader>
            <DialogBody className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor={editTitleId} required>
                  Title
                </Label>
                <Input
                  id={editTitleId}
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  maxLength={300}
                  disabled={savingEdit}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={editStatusId}>Status</Label>
                  <select
                    id={editStatusId}
                    value={editStatus}
                    onChange={(event) => setEditStatus(event.target.value as ActionStatus)}
                    disabled={savingEdit}
                    className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary focus-visible:border-accent-primary disabled:opacity-50"
                  >
                    {ACTION_STATUSES.map((statusOption) => (
                      <option key={statusOption} value={statusOption}>
                        {ACTION_STATUS_LABELS[statusOption]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={editDueId}>Due Date</Label>
                  <Input
                    id={editDueId}
                    type="date"
                    mono
                    value={editDueDate}
                    onChange={(event) => setEditDueDate(event.target.value)}
                    disabled={savingEdit}
                  />
                </div>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={savingEdit}
                onClick={() => setEditTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={savingEdit}>
                {savingEdit ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete action item"
        description={
          deleteTarget ? `Permanently delete "${deleteTarget.title}"?` : undefined
        }
        confirmLabel="Delete"
        variant="danger"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </section>
  );
}
