"use client";

import { AlertTriangle, RefreshCw, RotateCcw } from "lucide-react";
import { useState } from "react";
import {
  computeReferenceDiffFields,
  type PushConflict412,
} from "@/components/library/helpers";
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
import { StatusPill } from "@/components/ui/status-pill";

type ConflictCompareDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflict: PushConflict412 | null;
  retrying: boolean;
  discarding: boolean;
  errorMessage: string | null;
  onRetryPush: () => void | Promise<void>;
  onDiscardLocalEdits: () => void | Promise<void>;
};

export function ConflictCompareDialog({
  open,
  onOpenChange,
  conflict,
  retrying,
  discarding,
  errorMessage,
  onRetryPush,
  onDiscardLocalEdits,
}: ConflictCompareDialogProps) {
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  if (!conflict) return null;

  const busy = retrying || discarding;
  const remoteItem = conflict.remoteItem;
  const diffRows = remoteItem ? computeReferenceDiffFields(conflict.localReference, remoteItem) : [];
  const changedCount = diffRows.filter((row) => row.changed).length;

  function handleOpenChange(nextOpen: boolean) {
    if (busy && !nextOpen) return;
    if (!nextOpen) setConfirmingDiscard(false);
    onOpenChange(nextOpen);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="lg" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              className="shrink-0 text-status-pending-text"
            />
            Compare Remote Zotero Version
          </DialogTitle>
          <DialogDescription>
            This item changed in Zotero since it was last synced. Review the differences below before pushing your local edits or discarding them in favor of the remote version.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-text-muted">
                Key: <span className="text-text-primary">{conflict.localReference.zoteroKey ?? "—"}</span>
              </span>
              <span className="text-text-muted">·</span>
              <span className="font-mono text-[11px] text-text-muted">
                Local v{conflict.localReference.zoteroVersion ?? 0}
              </span>
              <span className="text-text-muted">→</span>
              <span className="font-mono text-[11px] text-status-pending-text">
                Remote v{remoteItem?.zoteroVersion ?? "?"}
              </span>
            </div>
            <StatusPill variant={changedCount > 0 ? "pending" : "neutral"}>
              {changedCount} {changedCount === 1 ? "field differs" : "fields differ"}
            </StatusPill>
          </div>

          {remoteItem ? (
            <div className="overflow-x-auto rounded-md border border-border-hairline">
              <table className="w-full border-collapse text-left text-[12px]/[1.4]">
                <thead>
                  <tr className="border-b border-border-hairline bg-bg-canvas">
                    <th className="eyebrow w-32 px-3 py-2 text-text-muted">Field</th>
                    <th className="eyebrow px-3 py-2 text-text-muted">Local Draft</th>
                    <th className="eyebrow px-3 py-2 text-text-muted">Remote Zotero</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-hairline">
                  {diffRows.map((row) => (
                    <tr
                      key={row.key}
                      className={row.changed ? "bg-status-pending-fill/40" : "bg-bg-surface"}
                    >
                      <td className="px-3 py-2 align-top font-medium text-text-muted">
                        <div className="flex items-center gap-1.5">
                          <span>{row.label}</span>
                          {row.changed && (
                            <span
                              aria-label="Changed"
                              className="size-1.5 shrink-0 rounded-full bg-status-pending-text"
                            />
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 align-top break-words whitespace-pre-wrap text-text-primary">
                        {row.localValue}
                      </td>
                      <td className="px-3 py-2 align-top break-words whitespace-pre-wrap text-text-primary">
                        {row.remoteValue}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-md border border-status-danger-border bg-status-danger-fill px-3.5 py-3 text-[12px] text-status-danger-text">
              The remote Zotero item could not be fetched for field comparison. You can close this dialog and verify the item in Zotero before retrying.
            </div>
          )}

          {confirmingDiscard && (
            <div
              role="alert"
              className="space-y-2.5 rounded-md border border-status-danger-border bg-status-danger-fill p-3.5 text-[12px]"
            >
              <p className="font-medium text-status-danger-text">
                Discard local edits and load the remote Zotero version?
              </p>
              <p className="text-text-muted">
                Your local bibliographic changes for this reference will be replaced with the current Zotero version. Paper links and SOTA notes are preserved.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busy}
                  onClick={() => void onDiscardLocalEdits()}
                >
                  {discarding ? "Discarding…" : "Confirm Discard Local Edits"}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => setConfirmingDiscard(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {errorMessage && (
            <p
              role="alert"
              className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
            >
              {errorMessage}
            </p>
          )}
        </DialogBody>

        <DialogFooter className="justify-between">
          <div>
            {!confirmingDiscard && (
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmingDiscard(true)}
              >
                <RotateCcw size={13} strokeWidth={1.75} aria-hidden="true" />
                Discard Local Edits
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => handleOpenChange(false)}
            >
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !remoteItem}
              onClick={() => void onRetryPush()}
            >
              <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
              {retrying ? "Pushing…" : "Retry Push After Review"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
