"use client";

import {
  ChevronDown,
  ChevronRight,
  FileText,
  MessageSquare,
  Pencil,
  Plus,
  Terminal,
  Trash2,
} from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { AdvisingActionBar } from "@/components/research/advising-action-bar";
import { AdvisingNoteModal } from "@/components/research/advising-note-modal";
import {
  ACTION_STATUS_LABELS,
  ACTION_STATUS_VARIANTS,
  extractErrorMessage,
} from "@/components/research/format-helpers";
import type {
  AdvisingActionCounts,
  AdvisingActionItem,
  AdvisingNoteItem,
  PaperSummary,
} from "@/components/research/types";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { MarkdownPreview } from "@/components/ui/markdown-preview";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

export type AdvisingTabProps = {
  researchId: string;
  papers: readonly PaperSummary[];
  initialNotes: readonly AdvisingNoteItem[];
  initialActions: readonly AdvisingActionItem[];
  initialCounts: AdvisingActionCounts;
  onOpenActionCountChange: (openTotal: number) => void;
};

type AdvisingNoteCardProps = {
  note: AdvisingNoteItem;
  onEdit: (note: AdvisingNoteItem) => void;
  onRequestDelete: (note: AdvisingNoteItem) => void;
};

function AdvisingNoteCard({ note, onEdit, onRequestDelete }: AdvisingNoteCardProps) {
  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const hasSummary = note.summary.trim().length > 0;

  return (
    <article className="space-y-3 border-b border-border-rule py-4 first:pt-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] text-text-muted tabular-nums">
              {note.sessionDate}
            </span>
            {note.advisor && (
              <span className="text-[12.5px] text-text-muted">{note.advisor}</span>
            )}
            {note.paperTitle && (
              <StatusPill variant="neutral">
                <FileText size={11} strokeWidth={1.75} aria-hidden="true" />
                <span className="max-w-[200px] truncate">{note.paperTitle}</span>
              </StatusPill>
            )}
            {note.createdVia === "api_token" && (
              <StatusPill variant="neutral" title="Added via API token">
                <Terminal size={10} strokeWidth={1.75} aria-hidden="true" />
                <span>Added via CLI ({note.actorLabel ?? "API token"})</span>
              </StatusPill>
            )}
          </div>
          <h3 className="text-[15px]/[1.3] font-semibold text-text-primary">{note.title}</h3>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onEdit(note)}
            aria-label={`Edit "${note.title}"`}
          >
            <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Edit</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onRequestDelete(note)}
            aria-label={`Delete "${note.title}"`}
            className="text-status-danger-text hover:bg-status-danger-fill hover:text-status-danger-text"
          >
            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
            <span>Delete</span>
          </Button>
        </div>
      </div>

      {note.decisions.length > 0 && (
        <ul className="space-y-1.5">
          {note.decisions.map((decision, idx) => (
            <li
              key={`${note.id}-decision-${idx}`}
              className="rounded-r border-l-2 border-accent-primary bg-accent-wash/50 py-1.5 pr-3 pl-3 text-[13px]/[1.45] text-text-primary"
            >
              <span className="font-semibold text-accent-primary">Decision.</span> {decision}
            </li>
          ))}
        </ul>
      )}

      {hasSummary && (
        <div className="space-y-2 border-t border-border-hairline pt-2.5">
          <button
            type="button"
            onClick={() => setSummaryExpanded((prev) => !prev)}
            aria-expanded={summaryExpanded}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-text-muted transition-colors hover:text-text-primary"
          >
            {summaryExpanded ? (
              <ChevronDown size={13} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <ChevronRight size={13} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{summaryExpanded ? "Hide meeting summary" : "Show meeting summary"}</span>
          </button>
          {summaryExpanded && (
            <div className="rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5">
              <MarkdownPreview content={note.summary} />
            </div>
          )}
        </div>
      )}

      {note.actionItems.length > 0 && (
        <div className="space-y-1.5 border-t border-border-hairline pt-2.5">
          <p className="eyebrow text-text-muted">Linked actions ({note.actionItems.length})</p>
          <ul className="space-y-1">
            {note.actionItems.map((action) => (
              <li
                key={action.id}
                className="flex flex-wrap items-center justify-between gap-2 text-[12px]"
              >
                <span
                  className={
                    action.status === "done"
                      ? "text-text-muted line-through"
                      : "text-text-primary"
                  }
                >
                  {action.title}
                </span>
                <div className="flex items-center gap-2">
                  {action.dueDate && (
                    <span className="font-mono text-[11px] text-text-muted tabular-nums">
                      {action.dueDate}
                    </span>
                  )}
                  <StatusPill variant={ACTION_STATUS_VARIANTS[action.status]}>
                    {ACTION_STATUS_LABELS[action.status]}
                  </StatusPill>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export function AdvisingTab({
  researchId,
  papers,
  initialNotes,
  initialActions,
  initialCounts,
  onOpenActionCountChange,
}: AdvisingTabProps) {
  const filterId = useId();
  const [notes, setNotes] = useState<readonly AdvisingNoteItem[]>(initialNotes);
  const [actions, setActions] = useState<readonly AdvisingActionItem[]>(initialActions);
  const [counts, setCounts] = useState<AdvisingActionCounts>(initialCounts);
  const [paperFilter, setPaperFilter] = useState<string>("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<AdvisingNoteItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdvisingNoteItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const refreshAdvising = useCallback(async () => {
    const [nextNotes, nextActions] = await Promise.all([
      api.advising.listNotes.query({ researchId }),
      api.advising.listActions.query({ researchId, includeDone: true }),
    ]);
    setNotes(nextNotes);
    setActions(nextActions.items);
    setCounts(nextActions.counts);
    onOpenActionCountChange(nextActions.counts.openTotal);
  }, [researchId, onOpenActionCountChange]);

  const filteredNotes = useMemo(() => {
    if (!paperFilter) return notes;
    return notes.filter((note) => note.paperId === paperFilter);
  }, [notes, paperFilter]);

  function openNewNoteModal() {
    setEditingNote(null);
    setModalOpen(true);
  }

  function openEditNoteModal(note: AdvisingNoteItem) {
    setEditingNote(note);
    setModalOpen(true);
  }

  async function handleConfirmDeleteNote() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.advising.deleteNote.mutate({ id: deleteTarget.id });
      await refreshAdvising();
      toast.success("Advising note deleted");
      setDeleteTarget(null);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not delete advising note."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="grid min-h-full grid-cols-1 lg:grid-cols-[minmax(0,68fr)_minmax(280px,32fr)]">
      <section className="order-2 min-w-0 border-t border-border-rule px-4 py-5 sm:px-6 lg:order-1 lg:border-t-0 lg:border-r">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-rule">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[15px]/[1.3] font-semibold tracking-[-0.01em] text-text-primary">
              Advising Notes ({filteredNotes.length})
            </h2>
            {papers.length > 0 && (
              <div className="flex items-center gap-1.5">
                <label htmlFor={filterId} className="sr-only">
                  Filter notes by paper
                </label>
                <select
                  id={filterId}
                  value={paperFilter}
                  onChange={(event) => setPaperFilter(event.target.value)}
                  className="h-7 rounded border border-border-rule-strong bg-bg-workplane px-2 text-[12px] text-text-primary transition-colors focus-visible:border-accent-primary"
                >
                  <option value="">All papers</option>
                  {papers.map((paper) => (
                    <option key={paper.id} value={paper.id}>
                      {paper.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <Button type="button" variant="primary" size="sm" onClick={openNewNoteModal}>
            <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>New Advising Note</span>
          </Button>
        </div>

        {filteredNotes.length === 0 ? (
          <div className="pt-4">
            <EmptyState
              icon={<MessageSquare size={18} strokeWidth={1.75} aria-hidden="true" />}
              title={paperFilter ? "No advising notes for this paper" : "No advising notes yet"}
              description={
                paperFilter
                  ? "Clear the paper filter or log a new advising meeting note."
                  : "Capture advisor decisions, meeting notes, and follow-up action items in one place."
              }
              action={
                paperFilter ? (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setPaperFilter("")}>
                    Show all notes
                  </Button>
                ) : (
                  <Button type="button" variant="primary" size="sm" onClick={openNewNoteModal}>
                    <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                    <span>New Advising Note</span>
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <div className="max-w-[72ch]">
            {filteredNotes.map((note) => (
              <AdvisingNoteCard
                key={note.id}
                note={note}
                onEdit={openEditNoteModal}
                onRequestDelete={setDeleteTarget}
              />
            ))}
          </div>
        )}
      </section>

      <aside className="order-1 bg-bg-workplane-subtle px-4 py-5 sm:px-5 lg:order-2">
        <AdvisingActionBar
          researchId={researchId}
          actions={actions}
          counts={counts}
          onRefresh={refreshAdvising}
        />
      </aside>

      <AdvisingNoteModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        researchId={researchId}
        papers={papers}
        editingNote={editingNote}
        onSaved={refreshAdvising}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete advising note"
        description="Delete this advising note? Linked action items will remain in the Action Items list as Standalone tasks and will not be deleted."
        confirmLabel="Delete Note"
        variant="danger"
        loading={deleting}
        onConfirm={handleConfirmDeleteNote}
      />
    </div>
  );
}
