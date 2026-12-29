"use client";

import {
  AlertTriangle,
  AppWindow,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  Plus,
  Unlink,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/papers/paper-constants";
import { useRegisterSotaFlush } from "@/components/session/sota-flush-registry";
import {
  formatAuthorsList,
  formatCitation,
  READ_STATUS_LABELS,
  READ_STATUSES,
  toUpdatedAtMs,
  VERIFICATION_LABELS,
  VERIFICATION_STATUSES,
  type DrawerFocusTarget,
  type PaperRefItem,
  type ReadStatus,
  type VerificationStatus,
} from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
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
import { StatusPill } from "@/components/ui/status-pill";
import { Textarea } from "@/components/ui/textarea";
import { buildZoteroDesktopUrl, toSafeExternalUrl } from "@/lib/provider-label";
import {
  getHiddenSotaColumns,
  getVisibleSotaColumns,
  type SotaColumn,
  type SotaFields,
} from "@/lib/sota/columns";
import { parseConflictPayload, type SotaFieldConflict } from "@/lib/sota/conflict";
import { api } from "@/trpc/client";

type DrawerSotaFieldProps = {
  paperRef: PaperRefItem;
  citation: string;
  column: SotaColumn;
  onSotaPatched: (paperRefId: string, sotaFields: SotaFields, updatedAt: Date) => void;
};

function DrawerSotaField({
  paperRef,
  citation,
  column,
  onSotaPatched,
}: DrawerSotaFieldProps) {
  const savedValue = paperRef.sotaFields[column.key] ?? "";
  const [draft, setDraft] = useState(savedValue);
  const [saving, setSaving] = useState(false);
  const [savedBriefly, setSavedBriefly] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [conflict, setConflict] = useState<SotaFieldConflict | null>(null);

  const draftRef = useRef(draft);
  const savedRef = useRef(savedValue);
  const updatedAtRef = useRef(paperRef.updatedAt);
  const savingRef = useRef(false);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);

  const [prevSaved, setPrevSaved] = useState({ id: paperRef.id, value: savedValue });
  if (prevSaved.id !== paperRef.id || prevSaved.value !== savedValue) {
    setPrevSaved({ id: paperRef.id, value: savedValue });
    if (!conflict && !saving) {
      setDraft(savedValue);
    }
  }

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    updatedAtRef.current = paperRef.updatedAt;
  }, [paperRef.updatedAt]);

  useEffect(() => {
    savedRef.current = savedValue;
  }, [savedValue]);

  useEffect(() => {
    if (!savedBriefly) return;
    const timer = setTimeout(() => setSavedBriefly(false), 1_400);
    return () => clearTimeout(timer);
  }, [savedBriefly]);

  const commitField = useCallback(
    async (nextValue: string, options: { force: boolean; overrideUpdatedAtMs?: number }) => {
      if (inFlightSaveRef.current) return inFlightSaveRef.current;
      if (!options.force && nextValue === savedRef.current) {
        setConflict(null);
        setErrorMessage("");
        return;
      }

      const promise = (async () => {
        savingRef.current = true;
        setSaving(true);
        setErrorMessage("");

        try {
          const result = await api.reference.patchSotaField.mutate({
            paperReferenceId: paperRef.id,
            key: column.key,
            value: nextValue,
            expectedUpdatedAt: options.overrideUpdatedAtMs ?? toUpdatedAtMs(updatedAtRef.current),
            force: options.force,
          });
          onSotaPatched(paperRef.id, result.sotaFields, result.updatedAt);
          setConflict(null);
          setSavedBriefly(true);
        } catch (cause) {
          const parsed = parseConflictPayload(cause);
          if (parsed?.type === "sota_field_conflict") {
            setConflict(parsed);
            throw cause;
          }
          setErrorMessage(extractErrorMessage(cause, `Could not save ${column.label}.`));
          throw cause;
        } finally {
          savingRef.current = false;
          inFlightSaveRef.current = null;
          setSaving(false);
        }
      })();

      inFlightSaveRef.current = promise;
      return promise;
    },
    [column.key, column.label, onSotaPatched, paperRef.id],
  );

  const isDirty = draft !== savedValue;
  const flushHandler = useMemo(() => {
    if (!isDirty) return null;
    return {
      id: `drawer:${paperRef.id}:${column.key}`,
      label: `${citation} · ${column.label}`,
      flush: async () => {
        await commitField(draftRef.current, { force: false });
      },
    };
  }, [citation, column.key, column.label, commitField, isDirty, paperRef.id]);

  useRegisterSotaFlush(flushHandler);

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      setDraft(savedValue);
      setConflict(null);
      setErrorMessage("");
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void commitField(draftRef.current, { force: false }).catch(() => {
        // Inline error or conflict shown below.
      });
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={`drawer-sota-${column.key}`}>
          <span>{column.label}</span>
          <span className="ml-1 font-mono text-[10px] font-normal text-text-muted">
            {column.key}
          </span>
        </Label>
        <span className="font-mono text-[10px] text-text-muted">
          {saving ? (
            <span className="inline-flex items-center gap-1 text-accent-primary">
              <Loader2 size={10} className="animate-spin" aria-hidden="true" />
              Saving…
            </span>
          ) : savedBriefly ? (
            <span className="inline-flex items-center gap-1 text-status-done-text">
              <Check size={10} strokeWidth={2} aria-hidden="true" />
              Saved
            </span>
          ) : isDirty ? (
            "Unsaved"
          ) : null}
        </span>
      </div>

      <Textarea
        id={`drawer-sota-${column.key}`}
        value={draft}
        rows={3}
        disabled={saving}
        placeholder={`Add ${column.label.toLowerCase()}…`}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (conflict !== null) return;
          void commitField(draftRef.current, { force: false }).catch(() => {
            // Handled inline.
          });
        }}
        onKeyDown={handleKeyDown}
        className="min-h-[72px] text-[12px]/[1.45]"
      />

      {errorMessage && !conflict && (
        <p role="alert" className="text-[11px]/[1.35] text-status-danger-text">
          {errorMessage}
        </p>
      )}

      {conflict && (
        <div
          role="alert"
          className="space-y-2 rounded-md border border-status-pending-text/30 bg-status-pending-fill p-2.5 text-[11px]/[1.4] text-status-pending-text"
        >
          <div className="flex items-start gap-1.5 font-medium">
            <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>Updated elsewhere. Your local draft is preserved.</span>
          </div>
          <div className="rounded border border-border-hairline bg-bg-canvas px-2 py-1.5 text-text-primary">
            <p className="eyebrow text-[9px] text-text-muted">Newer saved value</p>
            <p className="mt-0.5 whitespace-pre-wrap text-[11px]/[1.35]">
              {conflict.latestValue.trim().length > 0 ? conflict.latestValue : "(empty)"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={() => {
                onSotaPatched(
                  paperRef.id,
                  conflict.latestSotaFields,
                  new Date(conflict.updatedAtMs),
                );
                setDraft(conflict.latestValue);
                setConflict(null);
                setErrorMessage("");
              }}
            >
              Reload latest
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={saving}
              onClick={() => {
                const expectedMs = conflict.updatedAtMs;
                void commitField(draftRef.current, {
                  force: true,
                  overrideUpdatedAtMs: expectedMs,
                }).catch(() => {
                  // Handled inline.
                });
              }}
            >
              Overwrite
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export type ReferenceDetailDrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperRef: PaperRefItem | null;
  sotaColumns: readonly SotaColumn[];
  focusTarget: DrawerFocusTarget;
  onPaperRefUpdated: (updated: PaperRefItem) => void;
  onRowSotaPatched: (paperRefId: string, sotaFields: SotaFields, updatedAt: Date) => void;
  onRequestUnlink: (paperRef: PaperRefItem) => void;
};

export function ReferenceDetailDrawer({
  open,
  onOpenChange,
  paperRef,
  sotaColumns,
  focusTarget,
  onPaperRefUpdated,
  onRowSotaPatched,
  onRequestUnlink,
}: ReferenceDetailDrawerProps) {
  const [sectionInput, setSectionInput] = useState("");
  const [relevanceDraft, setRelevanceDraft] = useState(paperRef?.relevanceNotes ?? "");
  const [relevanceSaving, setRelevanceSaving] = useState(false);
  const [relevanceSaved, setRelevanceSaved] = useState(false);
  const [metaSaving, setMetaSaving] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);

  const sectionInputRef = useRef<HTMLInputElement | null>(null);
  const relevanceRef = useRef<HTMLTextAreaElement | null>(null);
  const relevanceDraftRef = useRef(relevanceDraft);

  const [prevRefSnapshot, setPrevRefSnapshot] = useState<{
    id: string | null;
    relevanceNotes: string;
  }>({
    id: paperRef?.id ?? null,
    relevanceNotes: paperRef?.relevanceNotes ?? "",
  });
  const currentRefId = paperRef?.id ?? null;
  const currentRelevance = paperRef?.relevanceNotes ?? "";
  if (
    prevRefSnapshot.id !== currentRefId ||
    prevRefSnapshot.relevanceNotes !== currentRelevance
  ) {
    setPrevRefSnapshot({ id: currentRefId, relevanceNotes: currentRelevance });
    if (paperRef) {
      setRelevanceDraft(paperRef.relevanceNotes);
      setSectionInput("");
      setHiddenOpen(false);
    }
  }

  useEffect(() => {
    relevanceDraftRef.current = relevanceDraft;
  }, [relevanceDraft]);

  useEffect(() => {
    if (!open || !paperRef) return;
    const timer = setTimeout(() => {
      if (focusTarget === "cited") {
        sectionInputRef.current?.focus();
      } else if (focusTarget === "relevance") {
        relevanceRef.current?.focus();
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [open, paperRef, focusTarget]);

  useEffect(() => {
    if (!relevanceSaved) return;
    const timer = setTimeout(() => setRelevanceSaved(false), 1_400);
    return () => clearTimeout(timer);
  }, [relevanceSaved]);

  const patchPaperRefMeta = useCallback(
    async (
      payload: {
        inSotaTable?: boolean;
        readStatus?: ReadStatus;
        verificationStatus?: VerificationStatus;
        citedInSections?: string[];
        relevanceNotes?: string;
      },
      options?: { isRelevance?: boolean },
    ) => {
      if (!paperRef) return;
      if (options?.isRelevance) {
        setRelevanceSaving(true);
      } else {
        setMetaSaving(true);
      }

      try {
        const updated = await api.reference.updatePaperRef.mutate({
          id: paperRef.id,
          ...payload,
        });
        onPaperRefUpdated({
          ...paperRef,
          ...updated,
        });
        if (options?.isRelevance) {
          setRelevanceSaved(true);
        }
      } catch (cause) {
        toast.error(extractErrorMessage(cause, "Could not update reference details."));
        throw cause;
      } finally {
        if (options?.isRelevance) {
          setRelevanceSaving(false);
        } else {
          setMetaSaving(false);
        }
      }
    },
    [onPaperRefUpdated, paperRef],
  );

  const citation = paperRef
    ? formatCitation(paperRef.reference.authors, paperRef.reference.year, paperRef.reference.title)
    : "";

  const isRelevanceDirty = Boolean(paperRef && relevanceDraft !== paperRef.relevanceNotes);

  const relevanceFlushHandler = useMemo(() => {
    if (!open || !paperRef || !isRelevanceDirty) return null;
    return {
      id: `drawer:${paperRef.id}:relevance`,
      label: `${citation} · Relevance Notes`,
      flush: async () => {
        await patchPaperRefMeta(
          { relevanceNotes: relevanceDraftRef.current },
          { isRelevance: true },
        );
      },
    };
  }, [citation, isRelevanceDirty, open, paperRef, patchPaperRefMeta]);

  useRegisterSotaFlush(relevanceFlushHandler);

  const visibleColumns = getVisibleSotaColumns(sotaColumns);
  const hiddenColumns = getHiddenSotaColumns(sotaColumns);

  const hiddenEntries = useMemo(() => {
    if (!paperRef) return [];
    const knownKeys = new Set(sotaColumns.map((col) => col.key));
    const entries: Array<{ key: string; label: string; value: string }> = [];

    for (const col of hiddenColumns) {
      const value = (paperRef.sotaFields[col.key] ?? "").trim();
      if (value.length > 0) {
        entries.push({ key: col.key, label: col.label, value });
      }
    }

    for (const [key, rawValue] of Object.entries(paperRef.sotaFields)) {
      if (knownKeys.has(key)) continue;
      const value = rawValue.trim();
      if (value.length > 0) {
        entries.push({ key, label: key, value });
      }
    }

    return entries;
  }, [hiddenColumns, paperRef, sotaColumns]);

  function handleAddSection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!paperRef) return;
    const trimmed = sectionInput.trim();
    if (!trimmed) return;
    if (paperRef.citedInSections.includes(trimmed)) {
      setSectionInput("");
      return;
    }
    const next = [...paperRef.citedInSections, trimmed];
    setSectionInput("");
    void patchPaperRefMeta({ citedInSections: next }).catch(() => {
      // Toast shown in patchPaperRefMeta.
    });
  }

  function handleRemoveSection(section: string) {
    if (!paperRef) return;
    const next = paperRef.citedInSections.filter((item) => item !== section);
    void patchPaperRefMeta({ citedInSections: next }).catch(() => {
      // Toast shown in patchPaperRefMeta.
    });
  }

  const safeZoteroWebUrl = toSafeExternalUrl(paperRef?.reference.zoteroUrl);
  const safeZoteroDesktopUrl = buildZoteroDesktopUrl(paperRef?.reference.zoteroKey);
  const safeRefUrl = toSafeExternalUrl(paperRef?.reference.url);

  return (
    <Drawer open={open && paperRef !== null} onOpenChange={onOpenChange}>
      <DrawerContent side="right" className="w-full sm:w-[440px]">
        {paperRef && (
          <>
            <DrawerHeader>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="eyebrow text-accent-primary">{citation}</span>
                {paperRef.reference.zoteroDeleted && (
                  <StatusPill variant="danger">Trashed in Zotero</StatusPill>
                )}
                {paperRef.reference.locallyModifiedAt && (
                  <StatusPill variant="pending">Modified locally</StatusPill>
                )}
              </div>
              <DrawerTitle className="mt-1">{paperRef.reference.title}</DrawerTitle>
              <DrawerDescription>
                {formatAuthorsList(paperRef.reference.authors)}
                {paperRef.reference.year ? ` · ${paperRef.reference.year}` : ""}
                {paperRef.reference.venue ? ` · ${paperRef.reference.venue}` : ""}
              </DrawerDescription>
            </DrawerHeader>

            <DrawerBody className="space-y-5">
              {/* Links & identifiers */}
              <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas p-3">
                <div className="flex flex-wrap items-center gap-2">
                  {safeZoteroWebUrl && (
                    <Button variant="secondary" size="sm" asChild>
                      <a href={safeZoteroWebUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={13} strokeWidth={1.75} aria-hidden="true" />
                        <span>Zotero Web</span>
                      </a>
                    </Button>
                  )}

                  {safeZoteroDesktopUrl && (
                    <Button variant="secondary" size="sm" asChild>
                      <a href={safeZoteroDesktopUrl}>
                        <AppWindow size={13} strokeWidth={1.75} aria-hidden="true" />
                        <span>Open in Zotero</span>
                      </a>
                    </Button>
                  )}

                  {paperRef.reference.localPdfPath && (
                    <CopyButton
                      value={paperRef.reference.localPdfPath}
                      label="Copy PDF Path"
                      copiedLabel="Path Copied"
                      toastMessage="Local PDF path copied."
                    />
                  )}

                  {safeRefUrl && (
                    <Button variant="ghost" size="sm" asChild>
                      <a href={safeRefUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink size={13} strokeWidth={1.75} aria-hidden="true" />
                        <span>Source URL</span>
                      </a>
                    </Button>
                  )}
                </div>

                {(paperRef.reference.doi ||
                  paperRef.reference.zoteroKey ||
                  paperRef.reference.localPdfPath) && (
                  <dl className="grid grid-cols-1 gap-1 pt-1 font-mono text-[11px] text-text-muted">
                    {paperRef.reference.doi && (
                      <div className="flex items-center gap-2">
                        <dt className="shrink-0 text-text-muted">DOI:</dt>
                        <dd className="truncate text-text-primary">{paperRef.reference.doi}</dd>
                      </div>
                    )}
                    {paperRef.reference.zoteroKey && (
                      <div className="flex items-center gap-2">
                        <dt className="shrink-0 text-text-muted">Zotero:</dt>
                        <dd className="text-text-primary">{paperRef.reference.zoteroKey}</dd>
                      </div>
                    )}
                    {paperRef.reference.localPdfPath && (
                      <div className="flex items-center gap-1.5">
                        <FileText size={11} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                        <dd className="truncate text-text-primary">
                          {paperRef.reference.localPdfPath}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </div>

              {/* Curation toggles */}
              <div className="space-y-3">
                <p className="eyebrow text-text-muted">Paper Curation</p>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2">
                  <div>
                    <span className="block text-[13px] font-medium text-text-primary">
                      Include in SOTA Table
                    </span>
                    <span className="block text-[11px] text-text-muted">
                      Show this study as a comparison row in the SOTA tab.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={paperRef.inSotaTable}
                    disabled={metaSaving}
                    onChange={(event) =>
                      void patchPaperRefMeta({ inSotaTable: event.target.checked }).catch(() => {})
                    }
                    className="size-4 accent-accent-primary"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <span className="eyebrow text-text-muted">Read Status</span>
                    <div className="flex gap-1 rounded-md border border-border-hairline bg-bg-canvas p-1">
                      {READ_STATUSES.map((status) => {
                        const active = paperRef.readStatus === status;
                        return (
                          <button
                            key={status}
                            type="button"
                            disabled={metaSaving}
                            aria-pressed={active}
                            onClick={() =>
                              void patchPaperRefMeta({ readStatus: status }).catch(() => {})
                            }
                            className={cn(
                              "flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150",
                              active
                                ? "bg-accent-primary text-accent-on-primary"
                                : "text-text-muted hover:text-text-primary",
                            )}
                          >
                            {READ_STATUS_LABELS[status]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="eyebrow text-text-muted">Verification</span>
                    <div className="flex gap-1 rounded-md border border-border-hairline bg-bg-canvas p-1">
                      {VERIFICATION_STATUSES.map((status) => {
                        const active = paperRef.verificationStatus === status;
                        return (
                          <button
                            key={status}
                            type="button"
                            disabled={metaSaving}
                            aria-pressed={active}
                            onClick={() =>
                              void patchPaperRefMeta({ verificationStatus: status }).catch(() => {})
                            }
                            className={cn(
                              "flex-1 rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150",
                              active
                                ? "bg-accent-primary text-accent-on-primary"
                                : "text-text-muted hover:text-text-primary",
                            )}
                          >
                            {VERIFICATION_LABELS[status]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Cited In sections */}
              <div className="space-y-2">
                <Label htmlFor="drawer-cited-section-input">Cited In Sections</Label>
                {paperRef.citedInSections.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {paperRef.citedInSections.map((section) => (
                      <span
                        key={section}
                        className="inline-flex items-center gap-1 rounded-[12px] border border-border-hairline bg-bg-canvas px-2 py-0.5 text-[11px] text-text-primary"
                      >
                        <span>{section}</span>
                        <button
                          type="button"
                          disabled={metaSaving}
                          aria-label={`Remove ${section}`}
                          onClick={() => handleRemoveSection(section)}
                          className="rounded-full p-0.5 text-text-muted hover:text-text-primary"
                        >
                          <X size={11} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <form onSubmit={handleAddSection} className="flex items-center gap-2">
                  <Input
                    ref={sectionInputRef}
                    id="drawer-cited-section-input"
                    value={sectionInput}
                    disabled={metaSaving}
                    onChange={(event) => setSectionInput(event.target.value)}
                    placeholder="e.g., Section 2.1, Introduction"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={metaSaving || sectionInput.trim().length === 0}
                  >
                    <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                    <span>Add</span>
                  </Button>
                </form>
              </div>

              {/* Relevance Notes */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="drawer-relevance-notes">Relevance Notes</Label>
                  <span className="font-mono text-[10px] text-text-muted">
                    {relevanceSaving
                      ? "Saving…"
                      : relevanceSaved
                        ? "Saved"
                        : isRelevanceDirty
                          ? "Unsaved"
                          : null}
                  </span>
                </div>
                <Textarea
                  ref={relevanceRef}
                  id="drawer-relevance-notes"
                  value={relevanceDraft}
                  rows={3}
                  disabled={relevanceSaving}
                  placeholder="Why this reference matters for this paper…"
                  onChange={(event) => setRelevanceDraft(event.target.value)}
                  onBlur={() => {
                    if (relevanceDraftRef.current === paperRef.relevanceNotes) return;
                    void patchPaperRefMeta(
                      { relevanceNotes: relevanceDraftRef.current },
                      { isRelevance: true },
                    ).catch(() => {});
                  }}
                />
              </div>

              {/* All visible SOTA columns in configured order */}
              <div className="space-y-3 border-t border-border-hairline pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="eyebrow text-text-muted">
                    SOTA Columns ({visibleColumns.length})
                  </p>
                  <span className="font-mono text-[10px] text-text-muted">Auto-saves on blur</span>
                </div>

                <div className="space-y-3.5">
                  {visibleColumns.map((column) => (
                    <DrawerSotaField
                      key={`${paperRef.id}:${column.key}`}
                      paperRef={paperRef}
                      citation={citation}
                      column={column}
                      onSotaPatched={onRowSotaPatched}
                    />
                  ))}
                </div>
              </div>

              {/* Collapsible Hidden column values (N) */}
              {(hiddenColumns.length > 0 || hiddenEntries.length > 0) && (
                <div className="rounded-md border border-border-hairline bg-bg-canvas">
                  <button
                    type="button"
                    aria-expanded={hiddenOpen}
                    onClick={() => setHiddenOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] font-medium text-text-muted transition-colors duration-150 hover:text-text-primary"
                  >
                    <span>Hidden column values ({hiddenEntries.length})</span>
                    {hiddenOpen ? (
                      <ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                    )}
                  </button>

                  {hiddenOpen && (
                    <div className="space-y-2.5 border-t border-border-hairline px-3 py-2.5">
                      {hiddenEntries.length === 0 ? (
                        <p className="text-[12px] text-text-muted">
                          No stored values in hidden columns for this study.
                        </p>
                      ) : (
                        hiddenEntries.map((entry) => (
                          <div key={entry.key} className="space-y-0.5">
                            <p className="eyebrow text-[10px] text-text-muted">
                              {entry.label}{" "}
                              <span className="lowercase">({entry.key})</span>
                            </p>
                            <p className="whitespace-pre-wrap text-[12px]/[1.4] text-text-primary">
                              {entry.value}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </DrawerBody>

            <DrawerFooter className="justify-between">
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => onRequestUnlink(paperRef)}
              >
                <Unlink size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Unlink from Paper</span>
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DrawerFooter>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}
