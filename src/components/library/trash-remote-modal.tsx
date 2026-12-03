"use client";

import { useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/library/helpers";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { api } from "@/trpc/client";

type TrashRemoteModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reference: {
    id: string;
    title: string;
    zoteroKey: string;
  } | null;
  onTrashed: () => void | Promise<void>;
};

export function TrashRemoteModal({
  open,
  onOpenChange,
  reference,
  onTrashed,
}: TrashRemoteModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!reference) return null;

  async function handleConfirm() {
    if (!reference) return;
    setLoading(true);
    setError(null);
    try {
      await api.zotero.trashRemoteItem.mutate({
        referenceId: reference.id,
        confirmZoteroKey: reference.zoteroKey,
      });
      toast.success("Moved item to Zotero Trash.");
      await onTrashed();
      onOpenChange(false);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not move item to Zotero Trash."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <ConfirmModal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setError(null);
        onOpenChange(nextOpen);
      }}
      title="Move item to Zotero Trash"
      description="This moves the remote Zotero item to your Zotero Trash (recoverable in Zotero, never permanently deleted). The local RisetKit record and any linked paper notes stay intact and will be marked Trashed in Zotero."
      confirmLabel="Trash in Zotero"
      variant="danger"
      loading={loading}
      confirmationValue={reference.zoteroKey}
      confirmationPlaceholder={reference.zoteroKey}
      confirmationMono
      onConfirm={handleConfirm}
    >
      <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5 text-[12px]">
        <p className="font-medium text-text-primary">{reference.title}</p>
        <p className="font-mono text-[11px] text-text-muted">Zotero key: {reference.zoteroKey}</p>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
        >
          {error}
        </p>
      )}
    </ConfirmModal>
  );
}
