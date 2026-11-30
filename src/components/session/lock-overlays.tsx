"use client";

import { LockKeyhole } from "lucide-react";
import { Dialog } from "radix-ui";

const TOAST_CLASS = "fixed right-3 z-30 flex max-w-[calc(100vw-24px)] items-center gap-3 rounded-md border px-4 py-3 shadow-sm";
const ACTION_BUTTON_CLASS = "shrink-0 rounded border border-border-hairline px-3 py-1.5 font-medium transition-colors hover:bg-accent-wash disabled:opacity-50";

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
        <aside data-idle-warning className={`${TOAST_CLASS} bottom-3 border-accent-primary bg-accent-wash`}>
          <p role="status">Your workspace will lock in less than a minute.</p>
          <button type="button" className={ACTION_BUTTON_CLASS} onClick={onStaySignedIn}>
            Stay signed in
          </button>
        </aside>
      )}
      {saveWarning && (
        <aside className={`${TOAST_CLASS} top-15 border-border-hairline bg-status-pending-fill text-status-pending-text`}>
          <p role="status">We couldn’t confirm that all your table edits were saved.</p>
          <button type="button" className={ACTION_BUTTON_CLASS} onClick={onDismissSaveWarning}>
            Dismiss
          </button>
        </aside>
      )}
      {lockError && unsaved.length === 0 && (
        <div role="alert" className={`${TOAST_CLASS} top-15 border-status-danger-border bg-status-danger-fill text-status-danger-text`}>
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
    <Dialog.Root
      open={unsaved.length > 0}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100vw-24px)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border-hairline bg-bg-surface p-5">
          <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold">
            <LockKeyhole aria-hidden="true" size={16} strokeWidth={1.75} /> Unsaved edits
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-text-muted">
            Some edits couldn’t be saved. Locking now may discard them.
          </Dialog.Description>
          <ul className="mt-2 list-disc space-y-1 ps-5">
            {unsaved.map((description, index) => (
              <li key={index}>{description}</li>
            ))}
          </ul>
          {lockError && (
            <p role="alert" className="mt-3 text-status-danger-text">
              Couldn’t lock the workspace. Try again.
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Dialog.Close className={ACTION_BUTTON_CLASS} disabled={busy}>
              Cancel
            </Dialog.Close>
            <button type="button" className={ACTION_BUTTON_CLASS} disabled={busy} onClick={onRetrySave}>
              {busy ? "Working…" : "Retry Save"}
            </button>
            <button type="button" className={ACTION_BUTTON_CLASS} disabled={busy} onClick={onLockAnyway}>
              Lock Anyway
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
