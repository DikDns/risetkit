"use client";

import { Plus, Trash2, X } from "lucide-react";
import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage, getLocalIsoDate } from "@/components/research/format-helpers";
import type { AdvisingNoteItem, PaperSummary } from "@/components/research/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarkdownEditorField } from "@/components/ui/markdown-preview";
import { api } from "@/trpc/client";

type InlineActionDraft = {
  key: string;
  title: string;
  dueDate: string;
};

export type AdvisingNoteModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  researchId: string;
  papers: readonly PaperSummary[];
  editingNote: AdvisingNoteItem | null;
  onSaved: () => Promise<void>;
};

export function AdvisingNoteModal(props: AdvisingNoteModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <AdvisingNoteModalForm key={props.editingNote?.id ?? "new"} {...props} />;
}

function AdvisingNoteModalForm({
  open,
  onOpenChange,
  researchId,
  papers,
  editingNote,
  onSaved,
}: AdvisingNoteModalProps) {
  const dateId = useId();
  const titleId = useId();
  const advisorId = useId();
  const paperIdInput = useId();
  const decisionInputId = useId();

  const [sessionDate, setSessionDate] = useState(() =>
    editingNote ? editingNote.sessionDate : getLocalIsoDate(),
  );
  const [title, setTitle] = useState(editingNote?.title ?? "");
  const [advisor, setAdvisor] = useState(editingNote?.advisor ?? "");
  const [paperId, setPaperId] = useState(editingNote?.paperId ?? "");
  const [decisions, setDecisions] = useState<string[]>(editingNote?.decisions ?? []);
  const [decisionDraft, setDecisionDraft] = useState("");
  const [summary, setSummary] = useState(editingNote?.summary ?? "");
  const [inlineActions, setInlineActions] = useState<InlineActionDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function addDecision() {
    const trimmed = decisionDraft.trim();
    if (!trimmed) return;
    setDecisions((prev) => [...prev, trimmed]);
    setDecisionDraft("");
  }

  function handleDecisionKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      addDecision();
    }
  }

  function removeDecision(index: number) {
    setDecisions((prev) => prev.filter((_, idx) => idx !== index));
  }

  function addInlineActionRow() {
    setInlineActions((prev) => [
      ...prev,
      { key: crypto.randomUUID(), title: "", dueDate: "" },
    ]);
  }

  function updateInlineAction(key: string, patch: Partial<InlineActionDraft>) {
    setInlineActions((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function removeInlineAction(key: string) {
    setInlineActions((prev) => prev.filter((row) => row.key !== key));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    const trimmedTitle = title.trim();
    if (!sessionDate) {
      setErrorMessage("Session date is required.");
      return;
    }
    if (!trimmedTitle) {
      setErrorMessage("Title is required.");
      return;
    }

    const finalDecisions = decisionDraft.trim()
      ? [...decisions, decisionDraft.trim()]
      : decisions;

    setSaving(true);
    setErrorMessage(null);

    try {
      if (editingNote) {
        await api.advising.updateNote.mutate({
          id: editingNote.id,
          sessionDate,
          title: trimmedTitle,
          advisor: advisor.trim() || null,
          paperId: paperId || null,
          decisions: finalDecisions,
          summary,
        });
        toast.success("Advising note updated");
      } else {
        const preparedActions = inlineActions
          .map((item) => ({
            title: item.title.trim(),
            dueDate: item.dueDate || null,
            status: "open" as const,
          }))
          .filter((item) => item.title.length > 0);

        await api.advising.createNote.mutate({
          researchId,
          sessionDate,
          title: trimmedTitle,
          advisor: advisor.trim() || null,
          paperId: paperId || null,
          decisions: finalDecisions,
          summary,
          actionItems: preparedActions,
        });
        toast.success(
          preparedActions.length > 0
            ? `Advising note created with ${preparedActions.length} action item${preparedActions.length === 1 ? "" : "s"}`
            : "Advising note created",
        );
      }

      onOpenChange(false);
      await onSaved();
    } catch (error) {
      setErrorMessage(extractErrorMessage(error, "Could not save advising note."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent size="lg" showCloseButton={!saving}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>
              {editingNote ? "Edit advising note" : "New advising note"}
            </DialogTitle>
            <DialogDescription>
              Capture meeting outcomes, advisor decisions, and follow-up action items.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            {errorMessage && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
              >
                {errorMessage}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor={dateId} required>
                  Session Date
                </Label>
                <Input
                  id={dateId}
                  type="date"
                  mono
                  value={sessionDate}
                  onChange={(event) => setSessionDate(event.target.value)}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor={titleId} required>
                  Title
                </Label>
                <Input
                  id={titleId}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Methodology & Baseline Review"
                  maxLength={200}
                  autoFocus
                  disabled={saving}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={advisorId}>Advisor</Label>
                <Input
                  id={advisorId}
                  value={advisor}
                  onChange={(event) => setAdvisor(event.target.value)}
                  placeholder="Dr. Elena Vance"
                  maxLength={120}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={paperIdInput}>Linked Paper</Label>
                <select
                  id={paperIdInput}
                  value={paperId}
                  onChange={(event) => setPaperId(event.target.value)}
                  disabled={saving}
                  className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary focus-visible:border-accent-primary disabled:opacity-50"
                >
                  <option value="">None (General research)</option>
                  {papers.map((paper) => (
                    <option key={paper.id} value={paper.id}>
                      {paper.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={decisionInputId}>Decisions</Label>
              {decisions.length > 0 && (
                <ul className="space-y-1.5">
                  {decisions.map((item, idx) => (
                    <li
                      key={`${item}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded border-l-2 border-accent-primary bg-accent-wash/40 px-2.5 py-1.5 text-[12px]"
                    >
                      <span className="text-text-primary">
                        <strong className="font-semibold text-accent-primary">Decision.</strong>{" "}
                        {item}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove decision ${idx + 1}`}
                        disabled={saving}
                        onClick={() => removeDecision(idx)}
                        className="shrink-0 text-text-muted hover:text-text-primary"
                      >
                        <X size={13} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex items-center gap-2">
                <Input
                  id={decisionInputId}
                  value={decisionDraft}
                  onChange={(event) => setDecisionDraft(event.target.value)}
                  onKeyDown={handleDecisionKeyDown}
                  placeholder="Add a key decision and press Enter…"
                  maxLength={500}
                  disabled={saving}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={saving || !decisionDraft.trim()}
                  onClick={addDecision}
                >
                  <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>
            </div>

            <MarkdownEditorField
              label="Summary"
              value={summary}
              onChange={setSummary}
              rows={6}
              disabled={saving}
              placeholder="Write meeting notes and feedback in Markdown…"
              emptyPreviewText="No summary written yet."
            />

            {!editingNote && (
              <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label>Follow-up Action Items (optional)</Label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    onClick={addInlineActionRow}
                  >
                    <Plus size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>Add action</span>
                  </Button>
                </div>

                {inlineActions.length === 0 ? (
                  <p className="text-[12px] text-text-muted">
                    Optionally attach action items that will be created together with this note.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {inlineActions.map((row) => (
                      <div key={row.key} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          value={row.title}
                          onChange={(event) =>
                            updateInlineAction(row.key, { title: event.target.value })
                          }
                          placeholder="Action item title…"
                          aria-label="Action item title"
                          maxLength={300}
                          disabled={saving}
                          className="flex-1"
                        />
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="date"
                            mono
                            value={row.dueDate}
                            onChange={(event) =>
                              updateInlineAction(row.key, { dueDate: event.target.value })
                            }
                            aria-label="Action item due date"
                            disabled={saving}
                            className="w-full sm:w-36"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Remove inline action item"
                            disabled={saving}
                            onClick={() => removeInlineAction(row.key)}
                          >
                            <Trash2 size={13} strokeWidth={1.75} className="text-status-danger-text" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving…" : editingNote ? "Save Note" : "Create Note"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
