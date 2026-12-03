"use client";

import { AlertTriangle, ExternalLink, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/library/helpers";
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
import { parseConflictPayload, type LinkedPaperSummary } from "@/lib/sota/conflict";
import { api } from "@/trpc/client";

export type DeleteTarget = {
  id: string;
  title: string;
  zoteroKey: string | null;
  linkedPapers?: LinkedPaperSummary[];
};

type DeleteReferenceDialogProps = {
  target: DeleteTarget | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: (id: string) => void | Promise<void>;
};

export function DeleteReferenceDialog({
  target,
  onOpenChange,
  onDeleted,
}: DeleteReferenceDialogProps) {
  const [deleting, setDeleting] = useState(false);
  const [blockedPapers, setBlockedPapers] = useState<LinkedPaperSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = target !== null;
  const effectiveBlocked = blockedPapers ?? (target?.linkedPapers && target.linkedPapers.length > 0 ? target.linkedPapers : null);

  function handleOpenChange(nextOpen: boolean) {
    if (deleting && !nextOpen) return;
    if (!nextOpen) {
      setBlockedPapers(null);
      setError(null);
    }
    onOpenChange(nextOpen);
  }

  async function handleConfirmDelete() {
    if (!target || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await api.reference.delete.mutate({ id: target.id });
      toast.success("Reference deleted from RisetKit.");
      setBlockedPapers(null);
      await onDeleted(target.id);
      onOpenChange(false);
    } catch (err) {
      const conflict = parseConflictPayload(err);
      if (conflict?.type === "reference_delete_blocked") {
        setBlockedPapers(conflict.linkedPapers);
      } else {
        setError(extractErrorMessage(err, "Could not delete reference."));
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent size="sm" showCloseButton={!deleting}>
        {effectiveBlocked ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-status-danger-text">
                <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                Cannot delete linked reference
              </DialogTitle>
              <DialogDescription>
                This reference is still linked to {effectiveBlocked.length}{" "}
                {effectiveBlocked.length === 1 ? "paper" : "papers"}. Unlink it from each paper first so SOTA table rows are not lost by accident.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3">
              {target && (
                <p className="rounded-md border border-border-hairline bg-bg-canvas px-3 py-2 text-[12px] font-medium text-text-primary">
                  {target.title}
                </p>
              )}
              <div className="space-y-1.5">
                <p className="eyebrow text-text-muted">Linked papers</p>
                <ul className="divide-y divide-border-hairline rounded-md border border-status-danger-border bg-status-danger-fill/40">
                  {effectiveBlocked.map((paper) => (
                    <li key={paper.paperId}>
                      <Link
                        href={`/research/${paper.researchSlug}/papers/${paper.paperId}`}
                        onClick={() => handleOpenChange(false)}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] text-text-primary transition-colors hover:bg-accent-wash"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium">{paper.paperTitle}</p>
                          <p className="truncate font-mono text-[11px] text-text-muted">
                            {paper.researchSlug}
                          </p>
                        </div>
                        <ExternalLink
                          size={13}
                          strokeWidth={1.75}
                          aria-hidden="true"
                          className="shrink-0 text-accent-primary"
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </DialogBody>
            <DialogFooter>
              <Button variant="secondary" size="sm" onClick={() => handleOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-status-danger-text" />
                Delete reference locally?
              </DialogTitle>
              <DialogDescription>
                This removes the reference from your RisetKit library. Your Zotero library is not touched.
              </DialogDescription>
            </DialogHeader>
            <DialogBody className="space-y-3">
              {target && (
                <div className="rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5 text-[12px]">
                  <p className="font-medium text-text-primary">{target.title}</p>
                  {target.zoteroKey && (
                    <p className="mt-1 font-mono text-[11px] text-text-muted">
                      Zotero item {target.zoteroKey} will remain in Zotero.
                    </p>
                  )}
                </div>
              )}
              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
                >
                  {error}
                </p>
              )}
            </DialogBody>
            <DialogFooter>
              <Button
                variant="secondary"
                size="sm"
                disabled={deleting}
                onClick={() => handleOpenChange(false)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
              >
                {deleting ? "Deleting…" : "Delete Reference"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
