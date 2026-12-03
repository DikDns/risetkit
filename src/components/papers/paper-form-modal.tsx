"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  PAPER_STATUS_LABELS,
  PAPER_STATUSES,
  PAPER_TYPE_LABELS,
  PAPER_TYPES,
  SELECT_FIELD_CLASS,
  type PaperStatus,
  type PaperType,
} from "@/components/papers/paper-constants";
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
import { isSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

export type EditablePaperSummary = {
  id: string;
  title: string;
  type: PaperType;
  status: PaperStatus;
  docUrl: string | null;
  zoteroCollectionKey: string | null;
  zoteroCollectionName: string | null;
};

type ZoteroCollectionOption = {
  key: string;
  name: string;
};

export type PaperFormModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  researchId: string;
  defaultZoteroCollectionName?: string | null;
  paper?: EditablePaperSummary | null;
  onSaved: () => void | Promise<void>;
};

export function PaperFormModal(props: PaperFormModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <PaperFormModalBody key={props.paper?.id ?? "new"} {...props} />;
}

function PaperFormModalBody({
  open,
  onOpenChange,
  researchId,
  defaultZoteroCollectionName,
  paper,
  onSaved,
}: PaperFormModalProps) {
  const isEditing = Boolean(paper);
  const titleId = useId();
  const typeId = useId();
  const statusId = useId();
  const docUrlId = useId();
  const collectionSelectId = useId();
  const collectionKeyId = useId();
  const collectionNameId = useId();

  const [title, setTitle] = useState(paper?.title ?? "");
  const [type, setType] = useState<PaperType>(paper?.type ?? "journal_article");
  const [status, setStatus] = useState<PaperStatus>(paper?.status ?? "draft");
  const [docUrl, setDocUrl] = useState(paper?.docUrl ?? "");
  const [zoteroCollectionKey, setZoteroCollectionKey] = useState(paper?.zoteroCollectionKey ?? "");
  const [zoteroCollectionName, setZoteroCollectionName] = useState(paper?.zoteroCollectionName ?? "");
  const [collections, setCollections] = useState<ZoteroCollectionOption[] | null>(null);
  const [loadingCollections, setLoadingCollections] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void api.zotero.listCollections
      .query()
      .then((result) => {
        if (!active) return;
        setCollections(
          result.collections.map((item) => ({ key: item.key, name: item.name })),
        );
      })
      .catch(() => {
        if (!active) return;
        setCollections(null);
      })
      .finally(() => {
        if (active) setLoadingCollections(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function handleCollectionSelect(selectedKey: string) {
    setZoteroCollectionKey(selectedKey);
    if (!selectedKey) {
      setZoteroCollectionName("");
      return;
    }
    const found = collections?.find((item) => item.key === selectedKey);
    setZoteroCollectionName(found?.name ?? "");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError("Paper title is required.");
      return;
    }

    const trimmedUrl = docUrl.trim();
    if (trimmedUrl.length > 0 && !isSafeExternalUrl(trimmedUrl)) {
      setError("Document URL must start with http:// or https://.");
      return;
    }

    const trimmedKey = zoteroCollectionKey.trim();
    const trimmedName = zoteroCollectionName.trim();

    setSubmitting(true);
    setError("");

    try {
      if (paper) {
        await api.paper.update.mutate({
          id: paper.id,
          title: trimmedTitle,
          type,
          status,
          docUrl: trimmedUrl.length > 0 ? trimmedUrl : null,
          zoteroCollectionKey: trimmedKey.length > 0 ? trimmedKey : null,
          zoteroCollectionName:
            trimmedKey.length > 0 ? (trimmedName.length > 0 ? trimmedName : null) : null,
        });
        toast.success("Paper updated.");
      } else {
        await api.paper.create.mutate({
          researchId,
          title: trimmedTitle,
          type,
          status,
          docUrl: trimmedUrl.length > 0 ? trimmedUrl : null,
          zoteroCollectionKey: trimmedKey.length > 0 ? trimmedKey : null,
          zoteroCollectionName:
            trimmedKey.length > 0 ? (trimmedName.length > 0 ? trimmedName : null) : null,
        });
        toast.success("Paper created.");
      }

      await onSaved();
      onOpenChange(false);
    } catch (cause) {
      setError(extractErrorMessage(cause, "Could not save paper."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent size="md" showCloseButton={!submitting}>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>{isEditing ? "Edit Paper" : "New Paper"}</DialogTitle>
            <DialogDescription>
              {isEditing
                ? "Update manuscript metadata, document link, or Zotero collection override."
                : "Create a paper or deliverable with its own reference list and SOTA comparison table."}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            {error && (
              <p
                role="alert"
                className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px]/[1.4] text-status-danger-text"
              >
                {error}
              </p>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={titleId} required>
                Title
              </Label>
              <Input
                id={titleId}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g., Literature Review & SOTA Comparison"
                maxLength={300}
                required
                disabled={submitting}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={typeId}>Type</Label>
                <select
                  id={typeId}
                  value={type}
                  onChange={(event) => setType(event.target.value as PaperType)}
                  disabled={submitting}
                  className={`w-full ${SELECT_FIELD_CLASS}`}
                >
                  {PAPER_TYPES.map((paperType) => (
                    <option key={paperType} value={paperType}>
                      {PAPER_TYPE_LABELS[paperType]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={statusId}>Status</Label>
                <select
                  id={statusId}
                  value={status}
                  onChange={(event) => setStatus(event.target.value as PaperStatus)}
                  disabled={submitting}
                  className={`w-full ${SELECT_FIELD_CLASS}`}
                >
                  {PAPER_STATUSES.map((paperStatus) => (
                    <option key={paperStatus} value={paperStatus}>
                      {PAPER_STATUS_LABELS[paperStatus]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={docUrlId}>Document URL</Label>
              <Input
                id={docUrlId}
                type="url"
                value={docUrl}
                onChange={(event) => setDocUrl(event.target.value)}
                placeholder="https://docs.google.com/... or https://www.overleaf.com/..."
                mono
                disabled={submitting}
              />
              <p className="text-[11px]/[1.4] text-text-muted">
                Optional link to Google Docs, OneDrive, Overleaf, or manuscript draft.
              </p>
            </div>

            <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="eyebrow text-text-muted">Zotero Collection Override</span>
                {zoteroCollectionKey.trim().length > 0 && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setZoteroCollectionKey("");
                      setZoteroCollectionName("");
                    }}
                    className="text-[11px] font-medium text-accent-primary hover:underline"
                  >
                    Reset to inherited
                  </button>
                )}
              </div>

              <p className="text-[12px]/[1.4] text-text-muted">
                {defaultZoteroCollectionName
                  ? `Leave blank to inherit the research default collection (${defaultZoteroCollectionName}).`
                  : "Leave blank to inherit the research default collection (if configured)."}
              </p>

              {collections !== null ? (
                <div className="space-y-1.5">
                  <Label htmlFor={collectionSelectId}>Collection</Label>
                  <select
                    id={collectionSelectId}
                    value={zoteroCollectionKey}
                    onChange={(event) => handleCollectionSelect(event.target.value)}
                    disabled={submitting || loadingCollections}
                    className={`w-full ${SELECT_FIELD_CLASS}`}
                  >
                    <option value="">Inherit from research</option>
                    {collections.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.name} ({item.key})
                      </option>
                    ))}
                    {zoteroCollectionKey &&
                      !collections.some((item) => item.key === zoteroCollectionKey) && (
                        <option value={zoteroCollectionKey}>
                          {zoteroCollectionName
                            ? `${zoteroCollectionName} (${zoteroCollectionKey})`
                            : zoteroCollectionKey}
                        </option>
                      )}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor={collectionKeyId}>Collection Key</Label>
                    <Input
                      id={collectionKeyId}
                      value={zoteroCollectionKey}
                      onChange={(event) => setZoteroCollectionKey(event.target.value)}
                      placeholder="e.g., AB12CD34"
                      mono
                      disabled={submitting}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={collectionNameId}>Collection Name</Label>
                    <Input
                      id={collectionNameId}
                      value={zoteroCollectionName}
                      onChange={(event) => setZoteroCollectionName(event.target.value)}
                      placeholder="Optional display label"
                      disabled={submitting}
                    />
                  </div>
                </div>
              )}
            </div>
          </DialogBody>

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Saving…" : isEditing ? "Save Changes" : "Create Paper"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
