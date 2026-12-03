"use client";

import {
  AlertTriangle,
  ExternalLink,
  FolderOpen,
  GitCompare,
  Save,
  Trash2,
  UploadCloud,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ConflictCompareDialog } from "@/components/library/conflict-compare-dialog";
import {
  extractErrorMessage,
  ITEM_TYPE_OPTIONS,
  parseAuthorsInput,
  parseTagsInput,
  serializeAuthorsInput,
  serializeTagsInput,
  type FullReference,
  type PushConflict412,
} from "@/components/library/helpers";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { Textarea } from "@/components/ui/textarea";
import { buildZoteroDesktopUrl, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

type ReferenceFormState = {
  title: string;
  itemType: string;
  authorsText: string;
  year: string;
  venue: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
  tagsText: string;
  localPdfPath: string;
  abstract: string;
};

function referenceToFormState(reference: FullReference): ReferenceFormState {
  return {
    title: reference.title,
    itemType: reference.itemType,
    authorsText: serializeAuthorsInput(reference.authors),
    year: reference.year !== null ? String(reference.year) : "",
    venue: reference.venue ?? "",
    volume: reference.volume ?? "",
    issue: reference.issue ?? "",
    pages: reference.pages ?? "",
    doi: reference.doi ?? "",
    url: reference.url ?? "",
    tagsText: serializeTagsInput(reference.tags),
    localPdfPath: reference.localPdfPath ?? "",
    abstract: reference.abstract ?? "",
  };
}

function formsEqual(a: ReferenceFormState, b: ReferenceFormState): boolean {
  return (
    a.title === b.title &&
    a.itemType === b.itemType &&
    a.authorsText === b.authorsText &&
    a.year === b.year &&
    a.venue === b.venue &&
    a.volume === b.volume &&
    a.issue === b.issue &&
    a.pages === b.pages &&
    a.doi === b.doi &&
    a.url === b.url &&
    a.tagsText === b.tagsText &&
    a.localPdfPath === b.localPdfPath &&
    a.abstract === b.abstract
  );
}

type EditReferenceDrawerProps = {
  referenceId: string | null;
  zoteroConnected: boolean;
  refreshSignal: number;
  onClose: () => void;
  onUpdated: () => void | Promise<void>;
  onRequestTrash: (target: { id: string; title: string; zoteroKey: string }) => void;
};

export function EditReferenceDrawer(props: EditReferenceDrawerProps) {
  if (!props.referenceId) {
    return (
      <Drawer
        open={false}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) props.onClose();
        }}
      />
    );
  }
  return (
    <EditReferenceDrawerBody
      key={`${props.referenceId}:${props.refreshSignal}`}
      {...props}
      referenceId={props.referenceId}
    />
  );
}

function EditReferenceDrawerBody({
  referenceId,
  zoteroConnected,
  onClose,
  onUpdated,
  onRequestTrash,
}: EditReferenceDrawerProps & { referenceId: string }) {
  const [reference, setReference] = useState<FullReference | null>(null);
  const [initialForm, setInitialForm] = useState<ReferenceFormState | null>(null);
  const [form, setForm] = useState<ReferenceFormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [conflict412, setConflict412] = useState<PushConflict412 | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [confirmDiscardInline, setConfirmDiscardInline] = useState(false);
  const [dirtyConfirmOpen, setDirtyConfirmOpen] = useState(false);

  const open = true;
  const busy = saving || pushing || discarding;

  const isDirty = useMemo(() => {
    if (!form || !initialForm) return false;
    return !formsEqual(form, initialForm);
  }, [form, initialForm]);

  const loadReference = useCallback(async (id: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const full = await api.reference.get.query({ id });
      setReference(full);
      const nextForm = referenceToFormState(full);
      setInitialForm(nextForm);
      setForm(nextForm);
    } catch (err) {
      setLoadError(extractErrorMessage(err, "Could not load reference details."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void api.reference.get
      .query({ id: referenceId })
      .then((full) => {
        if (!active) return;
        setReference(full);
        const nextForm = referenceToFormState(full);
        setInitialForm(nextForm);
        setForm(nextForm);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setLoadError(extractErrorMessage(err, "Could not load reference details."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [referenceId]);

  function requestClose() {
    if (busy) return;
    if (isDirty) {
      setDirtyConfirmOpen(true);
      return;
    }
    onClose();
  }

  function handleForceClose() {
    setDirtyConfirmOpen(false);
    onClose();
  }

  async function handleSave() {
    if (!reference || !form || busy) return;
    const title = form.title.trim();
    if (!title) {
      setActionError("Title is required.");
      return;
    }
    const parsedYear = form.year.trim() ? Number.parseInt(form.year.trim(), 10) : null;
    if (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1000 || parsedYear > 3000)) {
      setActionError("Year must be a valid 4-digit year.");
      return;
    }

    setSaving(true);
    setActionError(null);
    setStatusNotice(null);
    try {
      await api.reference.upsert.mutate({
        id: reference.id,
        title,
        itemType: form.itemType,
        authors: parseAuthorsInput(form.authorsText),
        year: parsedYear,
        venue: form.venue.trim() || null,
        volume: form.volume.trim() || null,
        issue: form.issue.trim() || null,
        pages: form.pages.trim() || null,
        doi: form.doi.trim() || null,
        url: form.url.trim() || null,
        tags: parseTagsInput(form.tagsText),
        localPdfPath: form.localPdfPath.trim() || null,
        abstract: form.abstract.trim() || null,
      });
      await loadReference(reference.id);
      await onUpdated();
      setStatusNotice("Changes saved.");
      toast.success("Reference updated.");
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not save reference changes."));
    } finally {
      setSaving(false);
    }
  }

  async function handlePushToZotero(options?: {
    expectedZoteroVersion?: number;
    existingRemoteDate?: string;
  }) {
    if (!reference || busy) return;
    setPushing(true);
    setActionError(null);
    setStatusNotice(null);
    try {
      const result = await api.zotero.pushReference.mutate({
        referenceId: reference.id,
        expectedZoteroVersion: options?.expectedZoteroVersion,
        existingRemoteDate: options?.existingRemoteDate,
      });

      if (result.status === "conflict_412") {
        setConflict412(result);
        setConfirmDiscardInline(false);
        return;
      }

      setConflict412(null);
      setCompareOpen(false);
      setConfirmDiscardInline(false);
      await loadReference(reference.id);
      await onUpdated();
      setStatusNotice(`Pushed to Zotero (${result.zoteroKey}, v${result.zoteroVersion}).`);
      toast.success("Pushed reference to Zotero.");
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not push reference to Zotero."));
    } finally {
      setPushing(false);
    }
  }

  async function handleDiscardLocalEdits() {
    if (!reference || busy) return;
    setDiscarding(true);
    setActionError(null);
    setStatusNotice(null);
    try {
      await api.zotero.discardLocalEdits.mutate({ referenceId: reference.id });
      setConflict412(null);
      setCompareOpen(false);
      setConfirmDiscardInline(false);
      await loadReference(reference.id);
      await onUpdated();
      setStatusNotice("Local edits discarded and remote Zotero version restored.");
      toast.success("Restored remote Zotero version.");
    } catch (err) {
      setActionError(extractErrorMessage(err, "Could not discard local edits."));
    } finally {
      setDiscarding(false);
    }
  }

  const safeWebUrl = toSafeExternalUrl(reference?.zoteroUrl);
  const desktopUrl = buildZoteroDesktopUrl(reference?.zoteroKey);

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) requestClose();
        }}
      >
        <DrawerContent
          side="right"
          onInteractOutside={(event) => {
            if (isDirty || busy) {
              event.preventDefault();
              if (!busy && isDirty) setDirtyConfirmOpen(true);
            }
          }}
          onEscapeKeyDown={(event) => {
            if (isDirty || busy) {
              event.preventDefault();
              if (!busy && isDirty) setDirtyConfirmOpen(true);
            }
          }}
        >
          <DrawerHeader>
            <div className="flex flex-wrap items-center gap-1.5">
              <DrawerTitle>Edit Reference</DrawerTitle>
              {reference?.locallyModifiedAt && (
                <StatusPill variant="pending">Modified locally</StatusPill>
              )}
              {reference?.zoteroDeleted && (
                <StatusPill variant="danger">Trashed in Zotero</StatusPill>
              )}
              {reference && !reference.zoteroKey && (
                <StatusPill variant="neutral">Local only</StatusPill>
              )}
            </div>
            <DrawerDescription>
              {reference?.zoteroKey
                ? "Editing bibliographic metadata or tags marks this item Modified locally until pushed to Zotero."
                : "Local reference in your shared library. Push to Zotero to create a synced item."}
            </DrawerDescription>
          </DrawerHeader>

          <DrawerBody className="space-y-4">
            {loading && !form ? (
              <div className="space-y-3">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : loadError ? (
              <div
                role="alert"
                className="space-y-2 rounded-md border border-status-danger-border bg-status-danger-fill p-3.5 text-[12px] text-status-danger-text"
              >
                <p>{loadError}</p>
                {referenceId && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadReference(referenceId)}
                  >
                    Retry
                  </Button>
                )}
              </div>
            ) : reference && form ? (
              <>
                {dirtyConfirmOpen && (
                  <div
                    role="alert"
                    className="space-y-2.5 rounded-md border border-status-pending-text/40 bg-status-pending-fill p-3 text-[12px]"
                  >
                    <p className="font-medium text-status-pending-text">
                      You have unsaved changes.
                    </p>
                    <p className="text-text-muted">
                      Discard your unsaved edits and close this drawer, or keep editing?
                    </p>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setDirtyConfirmOpen(false)}
                      >
                        Keep editing
                      </Button>
                      <Button variant="danger" size="sm" onClick={handleForceClose}>
                        Discard changes
                      </Button>
                    </div>
                  </div>
                )}

                {conflict412 && (
                  <div
                    role="alert"
                    data-conflict-412-banner
                    className="space-y-2.5 rounded-md border border-status-danger-border bg-status-danger-fill p-3.5 text-[12px]"
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        size={15}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-status-danger-text"
                      />
                      <div className="space-y-1">
                        <p className="font-semibold text-status-danger-text">
                          HTTP 412 Conflict — Remote Zotero version changed
                        </p>
                        <p className="text-text-muted">
                          Your local draft is preserved. Compare against Zotero v
                          {conflict412.remoteItem?.zoteroVersion ?? "?"} before retrying push, or discard local edits for this item.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busy}
                        onClick={() => setCompareOpen(true)}
                      >
                        <GitCompare size={13} strokeWidth={1.75} aria-hidden="true" />
                        Compare Remote Version
                      </Button>
                      {!confirmDiscardInline ? (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busy}
                          onClick={() => setConfirmDiscardInline(true)}
                        >
                          Discard Local Edits
                        </Button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={busy}
                            onClick={() => void handleDiscardLocalEdits()}
                          >
                            {discarding ? "Discarding…" : "Confirm Discard"}
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy}
                            onClick={() => setConfirmDiscardInline(false)}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {statusNotice && (
                  <p
                    role="status"
                    className="rounded-md border border-border-hairline bg-status-done-fill px-3 py-2 text-[12px] text-status-done-text"
                  >
                    {statusNotice}
                  </p>
                )}

                {actionError && (
                  <p
                    role="alert"
                    className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
                  >
                    {actionError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-text-muted">
                    <span>
                      Zotero:{" "}
                      <span className="text-text-primary">{reference.zoteroKey ?? "Local only"}</span>
                    </span>
                    {reference.zoteroVersion !== null && (
                      <span>· v{reference.zoteroVersion}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {safeWebUrl && (
                      <a
                        href={safeWebUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-border-hairline bg-bg-surface px-2 py-0.5 text-[11px] text-text-primary transition-colors hover:border-accent-primary hover:text-accent-primary"
                      >
                        Web
                        <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
                      </a>
                    )}
                    {desktopUrl && (
                      <a
                        href={desktopUrl}
                        className="inline-flex items-center gap-1 rounded border border-border-hairline bg-bg-surface px-2 py-0.5 text-[11px] text-text-primary transition-colors hover:border-accent-primary hover:text-accent-primary"
                      >
                        Desktop
                        <FolderOpen size={11} strokeWidth={1.75} aria-hidden="true" />
                      </a>
                    )}
                    {reference.localPdfPath && (
                      <CopyButton
                        value={reference.localPdfPath}
                        label="PDF"
                        copiedLabel="Copied"
                        toastMessage="Local PDF path copied."
                        className="h-6 px-2 text-[11px]"
                      />
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-ref-title" required>
                      Title
                    </Label>
                    <Input
                      id="edit-ref-title"
                      value={form.title}
                      onChange={(event) => setForm((prev) => prev && { ...prev, title: event.target.value })}
                      disabled={busy}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="edit-ref-authors">Authors</Label>
                      <Input
                        id="edit-ref-authors"
                        value={form.authorsText}
                        onChange={(event) =>
                          setForm((prev) => prev && { ...prev, authorsText: event.target.value })
                        }
                        placeholder="Last, First; Last, First"
                        disabled={busy}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-ref-year">Year</Label>
                      <Input
                        id="edit-ref-year"
                        value={form.year}
                        onChange={(event) => setForm((prev) => prev && { ...prev, year: event.target.value })}
                        inputMode="numeric"
                        mono
                        disabled={busy}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-ref-type">Item Type</Label>
                      <select
                        id="edit-ref-type"
                        value={form.itemType}
                        onChange={(event) =>
                          setForm((prev) => prev && { ...prev, itemType: event.target.value })
                        }
                        disabled={busy}
                        className="h-8 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary transition-colors duration-150 focus-visible:border-accent-primary disabled:opacity-50"
                      >
                        {ITEM_TYPE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                        {!ITEM_TYPE_OPTIONS.some((option) => option.value === form.itemType) && (
                          <option value={form.itemType}>{form.itemType}</option>
                        )}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-ref-venue">Venue / Journal</Label>
                      <Input
                        id="edit-ref-venue"
                        value={form.venue}
                        onChange={(event) =>
                          setForm((prev) => prev && { ...prev, venue: event.target.value })
                        }
                        disabled={busy}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-ref-volume">Volume</Label>
                      <Input
                        id="edit-ref-volume"
                        value={form.volume}
                        onChange={(event) =>
                          setForm((prev) => prev && { ...prev, volume: event.target.value })
                        }
                        mono
                        disabled={busy}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-ref-issue">Issue</Label>
                      <Input
                        id="edit-ref-issue"
                        value={form.issue}
                        onChange={(event) =>
                          setForm((prev) => prev && { ...prev, issue: event.target.value })
                        }
                        mono
                        disabled={busy}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="edit-ref-pages">Pages</Label>
                      <Input
                        id="edit-ref-pages"
                        value={form.pages}
                        onChange={(event) =>
                          setForm((prev) => prev && { ...prev, pages: event.target.value })
                        }
                        mono
                        disabled={busy}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-ref-doi">DOI</Label>
                    <Input
                      id="edit-ref-doi"
                      value={form.doi}
                      onChange={(event) => setForm((prev) => prev && { ...prev, doi: event.target.value })}
                      placeholder="10.1000/xyz123"
                      mono
                      disabled={busy}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-ref-url">Reference URL</Label>
                    <Input
                      id="edit-ref-url"
                      type="url"
                      value={form.url}
                      onChange={(event) => setForm((prev) => prev && { ...prev, url: event.target.value })}
                      mono
                      disabled={busy}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-ref-tags">Tags</Label>
                    <Input
                      id="edit-ref-tags"
                      value={form.tagsText}
                      onChange={(event) =>
                        setForm((prev) => prev && { ...prev, tagsText: event.target.value })
                      }
                      placeholder="comma, separated, tags"
                      disabled={busy}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-ref-pdf">Local PDF Path</Label>
                    <Input
                      id="edit-ref-pdf"
                      value={form.localPdfPath}
                      onChange={(event) =>
                        setForm((prev) => prev && { ...prev, localPdfPath: event.target.value })
                      }
                      placeholder="~/papers/reference.pdf"
                      mono
                      disabled={busy}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="edit-ref-abstract">Abstract</Label>
                    <Textarea
                      id="edit-ref-abstract"
                      value={form.abstract}
                      onChange={(event) =>
                        setForm((prev) => prev && { ...prev, abstract: event.target.value })
                      }
                      rows={5}
                      disabled={busy}
                    />
                  </div>
                </div>

                {reference.linkedPapers.length > 0 && (
                  <div className="space-y-1.5 border-t border-border-hairline pt-3.5">
                    <p className="eyebrow text-text-muted">
                      Linked papers ({reference.linkedPapers.length})
                    </p>
                    <ul className="space-y-1">
                      {reference.linkedPapers.map((paper) => (
                        <li key={paper.paperId}>
                          <Link
                            href={`/research/${paper.researchSlug}/papers/${paper.paperId}`}
                            className="flex items-center justify-between gap-2 rounded border border-border-hairline bg-bg-canvas px-2.5 py-1.5 text-[12px] text-text-primary transition-colors hover:border-accent-primary hover:text-accent-primary"
                          >
                            <span className="truncate">{paper.paperTitle}</span>
                            <span className="shrink-0 font-mono text-[11px] text-text-muted">
                              {paper.researchSlug}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-2 border-t border-border-hairline pt-3.5">
                  <p className="eyebrow text-text-muted">Zotero actions</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || isDirty || !zoteroConnected || reference.zoteroDeleted}
                      onClick={() => void handlePushToZotero()}
                      title={
                        !zoteroConnected
                          ? "Connect Zotero in Settings first"
                          : isDirty
                            ? "Save local changes before pushing to Zotero"
                            : undefined
                      }
                    >
                      <UploadCloud size={13} strokeWidth={1.75} aria-hidden="true" />
                      {pushing ? "Pushing…" : "Push to Zotero"}
                    </Button>
                    {reference.zoteroKey && !reference.zoteroDeleted && (
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busy || !zoteroConnected}
                        onClick={() =>
                          onRequestTrash({
                            id: reference.id,
                            title: reference.title,
                            zoteroKey: reference.zoteroKey!,
                          })
                        }
                      >
                        <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                        Trash in Zotero
                      </Button>
                    )}
                  </div>
                  {!zoteroConnected && (
                    <p className="text-[11px] text-text-muted">
                      Zotero is not connected.{" "}
                      <Link href="/settings#zotero" className="text-accent-primary hover:underline">
                        Connect in Settings
                      </Link>
                    </p>
                  )}
                  {isDirty && zoteroConnected && (
                    <p className="text-[11px] text-text-muted">
                      Save your changes first before pushing to Zotero.
                    </p>
                  )}
                </div>
              </>
            ) : null}
          </DrawerBody>

          <DrawerFooter className="justify-between">
            <span className="text-[11px] text-text-muted">
              {isDirty ? "Unsaved changes" : "All changes saved"}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={requestClose}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={busy || !isDirty || !form}
                onClick={() => void handleSave()}
              >
                <Save size={13} strokeWidth={1.75} aria-hidden="true" />
                {saving ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      <ConflictCompareDialog
        open={compareOpen}
        onOpenChange={setCompareOpen}
        conflict={conflict412}
        retrying={pushing}
        discarding={discarding}
        errorMessage={actionError}
        onRetryPush={() => {
          if (!conflict412?.remoteItem) return;
          return handlePushToZotero({
            expectedZoteroVersion: conflict412.remoteItem.zoteroVersion,
            existingRemoteDate: conflict412.remoteDate ?? undefined,
          });
        }}
        onDiscardLocalEdits={handleDiscardLocalEdits}
      />
    </>
  );
}
