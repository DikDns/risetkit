"use client";

import { AlertTriangle, LockKeyhole } from "lucide-react";
import { UNSAVED_FLUSH_WARNING_MESSAGE } from "@/components/session/sota-flush-registry";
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

const TOAST_CLASS =
  "fixed right-3 z-30 flex max-w-[calc(100vw-24px)] items-center gap-3 rounded-md border px-4 py-3 text-[12px]/[1.4] shadow-sm transition-opacity duration-150";

type SessionLockOverlaysProps = {
  idleWarning: boolean;
  saveWarning: boolean;
  lockError: boolean;
  unsaved: string[];
  busy: boolean;
  onStaySignedIn: () => void;
  onDismissSaveWarning: () => void;
  onCloseUnsaved: () => void;
  onRetrySave: () => void;
  onLockAnyway: () => void;
};

export function SessionLockOverlays({
  idleWarning,
  saveWarning,
  lockError,
  unsaved,
  busy,
  onStaySignedIn,
  onDismissSaveWarning,
  onCloseUnsaved,
  onRetrySave,
  onLockAnyway,
}: SessionLockOverlaysProps) {
  return (
    <>
      {idleWarning && (
        <aside data-idle-warning className={`${TOAST_CLASS} bottom-3 border-accent-primary bg-accent-wash text-text-primary`}>
          <p role="status">Your workspace will lock in less than a minute.</p>
          <Button variant="secondary" size="sm" onClick={onStaySignedIn}>
            Stay signed in
          </Button>
        </aside>
      )}
      {saveWarning && (
        <aside className={`${TOAST_CLASS} top-15 border-border-hairline bg-status-pending-fill text-status-pending-text`}>
          <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
          <p role="status">{UNSAVED_FLUSH_WARNING_MESSAGE}</p>
          <Button variant="secondary" size="sm" onClick={onDismissSaveWarning}>
            Dismiss
          </Button>
        </aside>
      )}
      {lockError && unsaved.length === 0 && (
        <div
          role="alert"
          className={`${TOAST_CLASS} top-15 border-status-danger-border bg-status-danger-fill text-status-danger-text`}
        >
          Couldn’t lock the workspace. Try again.
        </div>
      )}
      <UnsavedEditsDialog
        unsaved={unsaved}
        lockError={lockError}
        busy={busy}
        onClose={onCloseUnsaved}
        onRetrySave={onRetrySave}
        onLockAnyway={onLockAnyway}
      />
    </>
  );
}

type UnsavedEditsDialogProps = {
  unsaved: string[];
  lockError: boolean;
  busy: boolean;
  onClose: () => void;
  onRetrySave: () => void;
  onLockAnyway: () => void;
};

function UnsavedEditsDialog({
  unsaved,
  lockError,
  busy,
  onClose,
  onRetrySave,
  onLockAnyway,
}: UnsavedEditsDialogProps) {
  return (
    <Dialog
      open={unsaved.length > 0}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent size="sm" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LockKeyhole aria-hidden="true" size={16} strokeWidth={1.75} />
            Unsaved SOTA edits
          </DialogTitle>
          <DialogDescription>
            The following table edits could not be confirmed saved within 3 seconds. Locking now may discard them.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ul className="space-y-1.5 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5 text-[12px]/[1.4]">
            {unsaved.map((label, index) => (
              <li key={`${label}-${index}`} className="flex items-center gap-2 text-text-primary">
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-pending-text" />
                <span className="truncate font-mono text-[11px]">{label}</span>
              </li>
            ))}
          </ul>
          {lockError && (
            <p role="alert" className="mt-3 text-[12px] text-status-danger-text">
              Couldn’t lock the workspace. Try again.
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={onRetrySave}>
            {busy ? "Saving…" : "Retry Save"}
          </Button>
          <Button variant="danger" size="sm" disabled={busy} onClick={onLockAnyway}>
            Lock Anyway
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
