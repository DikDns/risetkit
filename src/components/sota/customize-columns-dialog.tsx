"use client";

import { ArrowDown, ArrowUp, Eye, EyeOff, Plus } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/papers/paper-constants";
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
import {
  addSotaColumn,
  getHiddenSotaColumns,
  getVisibleSotaColumns,
  hideSotaColumn,
  normalizeSotaColumns,
  restoreSotaColumn,
  sotaColumnKeySchema,
  type SotaColumn,
} from "@/lib/sota/columns";
import { api } from "@/trpc/client";

export type CustomizeColumnsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  columns: readonly SotaColumn[];
  onColumnsUpdated: (columns: SotaColumn[], updatedAt: Date) => void;
};

function suggestColumnKey(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+/, "")
    .replace(/_+$/, "")
    .slice(0, 32);
  if (!slug) return "";
  return /^[a-z]/.test(slug) ? slug : `col_${slug}`.slice(0, 32);
}

export function CustomizeColumnsDialog(props: CustomizeColumnsDialogProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  const key = props.columns
    .map((col) => `${col.key}:${col.label}:${String(Boolean(col.hidden))}`)
    .join("|");
  return <CustomizeColumnsDialogBody key={key} {...props} />;
}

function CustomizeColumnsDialogBody({
  open,
  onOpenChange,
  paperId,
  columns,
  onColumnsUpdated,
}: CustomizeColumnsDialogProps) {
  const newLabelId = useId();
  const newKeyId = useId();

  const [draftColumns, setDraftColumns] = useState<SotaColumn[]>(() =>
    normalizeSotaColumns(columns),
  );
  const [newLabel, setNewLabel] = useState("");
  const [newKey, setNewKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [addError, setAddError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const visibleColumns = getVisibleSotaColumns(draftColumns);
  const hiddenColumns = getHiddenSotaColumns(draftColumns);

  function handleRename(key: string, label: string) {
    setDraftColumns((prev) =>
      prev.map((col) => (col.key === key ? { ...col, label } : col)),
    );
  }

  function handleMoveVisible(visibleIndex: number, direction: -1 | 1) {
    const targetVisibleIndex = visibleIndex + direction;
    if (targetVisibleIndex < 0 || targetVisibleIndex >= visibleColumns.length) return;
    const movingKey = visibleColumns[visibleIndex]?.key;
    const targetKey = visibleColumns[targetVisibleIndex]?.key;
    if (!movingKey || !targetKey) return;

    setDraftColumns((prev) => {
      const next = [...prev];
      const idxA = next.findIndex((col) => col.key === movingKey);
      const idxB = next.findIndex((col) => col.key === targetKey);
      if (idxA === -1 || idxB === -1) return prev;
      const temp = next[idxA]!;
      next[idxA] = next[idxB]!;
      next[idxB] = temp;
      return next;
    });
  }

  function handleHide(key: string) {
    if (visibleColumns.length <= 1) return;
    try {
      setDraftColumns((prev) => hideSotaColumn(prev, key));
      setSaveError("");
    } catch (cause) {
      setSaveError(extractErrorMessage(cause, "Cannot hide the last visible column."));
    }
  }

  function handleRestore(key: string) {
    try {
      setDraftColumns((prev) => restoreSotaColumn(prev, key));
      setSaveError("");
    } catch (cause) {
      setSaveError(extractErrorMessage(cause, "Could not restore column."));
    }
  }

  function handleAddColumn() {
    const trimmedLabel = newLabel.trim();
    const trimmedKey = newKey.trim();

    if (!trimmedLabel) {
      setAddError("Enter a column label.");
      return;
    }

    const keyValidation = sotaColumnKeySchema.safeParse(trimmedKey);
    if (!keyValidation.success) {
      setAddError("Key must match ^[a-z][a-z0-9_]{0,31}$ (lowercase letters, digits, underscores).");
      return;
    }

    if (draftColumns.some((col) => col.key === trimmedKey)) {
      setAddError(`Column key "${trimmedKey}" already exists.`);
      return;
    }

    try {
      setDraftColumns((prev) => addSotaColumn(prev, { key: trimmedKey, label: trimmedLabel }));
      setNewLabel("");
      setNewKey("");
      setKeyTouched(false);
      setAddError("");
    } catch (cause) {
      setAddError(extractErrorMessage(cause, "Could not add column."));
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const emptyLabel = draftColumns.find((col) => col.label.trim().length === 0);
    if (emptyLabel) {
      setSaveError(`Column "${emptyLabel.key}" requires a non-empty label.`);
      return;
    }

    setSaving(true);
    setSaveError("");

    try {
      const result = await api.paper.updateSotaColumns.mutate({
        paperId,
        columns: normalizeSotaColumns(draftColumns),
      });
      onColumnsUpdated(result.sotaColumns, result.updatedAt);
      toast.success("SOTA columns updated.");
      onOpenChange(false);
    } catch (cause) {
      setSaveError(extractErrorMessage(cause, "Could not save SOTA columns."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent size="md" showCloseButton={!saving}>
        <form onSubmit={(event) => void handleSave(event)}>
          <DialogHeader>
            <DialogTitle>Customize SOTA Columns</DialogTitle>
            <DialogDescription>
              Rename, reorder, add, or hide columns. Hiding a column preserves all saved cell values
              and can be restored anytime.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-5">
            {saveError && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
              >
                {saveError}
              </p>
            )}

            <div className="space-y-2">
              <p className="eyebrow text-text-muted">Visible Columns ({visibleColumns.length})</p>
              <div className="divide-y divide-border-hairline rounded-md border border-border-hairline bg-bg-canvas">
                {visibleColumns.map((column, index) => {
                  const isLastVisible = visibleColumns.length <= 1;
                  return (
                    <div
                      key={column.key}
                      className="flex flex-wrap items-center gap-2 px-3 py-2"
                    >
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Move ${column.label} up`}
                          disabled={saving || index === 0}
                          onClick={() => handleMoveVisible(index, -1)}
                        >
                          <ArrowUp size={13} strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7"
                          aria-label={`Move ${column.label} down`}
                          disabled={saving || index === visibleColumns.length - 1}
                          onClick={() => handleMoveVisible(index, 1)}
                        >
                          <ArrowDown size={13} strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      </div>

                      <div className="min-w-0 flex-1">
                        <Input
                          aria-label={`Label for ${column.key}`}
                          value={column.label}
                          maxLength={80}
                          disabled={saving}
                          onChange={(event) => handleRename(column.key, event.target.value)}
                          className="h-7 text-[12px]"
                        />
                      </div>

                      <span className="shrink-0 rounded bg-bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
                        {column.key}
                      </span>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={saving || isLastVisible}
                        title={
                          isLastVisible
                            ? "At least one column must remain visible"
                            : `Hide ${column.label}`
                        }
                        onClick={() => handleHide(column.key)}
                      >
                        <EyeOff size={13} strokeWidth={1.75} aria-hidden="true" />
                        <span>Hide</span>
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 rounded-md border border-border-hairline bg-bg-canvas p-3">
              <p className="eyebrow text-text-muted">Add Custom Column</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor={newLabelId}>Label</Label>
                  <Input
                    id={newLabelId}
                    value={newLabel}
                    placeholder="e.g., Metrics"
                    maxLength={80}
                    disabled={saving}
                    onChange={(event) => {
                      const next = event.target.value;
                      setNewLabel(next);
                      if (!keyTouched) {
                        setNewKey(suggestColumnKey(next));
                      }
                      setAddError("");
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={newKeyId}>Key</Label>
                  <Input
                    id={newKeyId}
                    value={newKey}
                    placeholder="e.g., metrics"
                    mono
                    maxLength={32}
                    disabled={saving}
                    onChange={(event) => {
                      setKeyTouched(true);
                      setNewKey(event.target.value);
                      setAddError("");
                    }}
                  />
                </div>
              </div>
              {addError && (
                <p role="alert" className="text-[11px]/[1.35] text-status-danger-text">
                  {addError}
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] text-text-muted">
                  Pattern: ^[a-z][a-z0-9_]&#123;0,31&#125;$
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={saving}
                  onClick={handleAddColumn}
                >
                  <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Add Column</span>
                </Button>
              </div>
            </div>

            {hiddenColumns.length > 0 && (
              <div className="space-y-2">
                <p className="eyebrow text-text-muted">
                  Restore Hidden Columns ({hiddenColumns.length})
                </p>
                <div className="divide-y divide-border-hairline rounded-md border border-border-hairline bg-bg-canvas">
                  {hiddenColumns.map((column) => (
                    <div
                      key={column.key}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[12px] font-medium text-text-primary">
                          {column.label}
                        </span>
                        <span className="shrink-0 rounded bg-bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text-muted">
                          {column.key}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => handleRestore(column.key)}
                      >
                        <Eye size={13} strokeWidth={1.75} aria-hidden="true" />
                        <span>Restore</span>
                      </Button>
                    </div>
                  ))}
                </div>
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
              {saving ? "Saving…" : "Save Columns"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
