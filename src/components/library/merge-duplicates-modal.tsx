"use client";

import { AlertTriangle, ArrowLeftRight, CheckCircle2, Info, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  formatAuthors,
  isConflictError,
  type LibraryItem,
  type MergePreviewResult,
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

type PickerCandidate = Pick<
  LibraryItem,
  "id" | "title" | "authors" | "year" | "zoteroKey" | "zoteroDeleted" | "linkedPaperCount"
>;

type ReferencePickerProps = {
  id: string;
  label: string;
  selectedId: string;
  excludeId: string;
  candidates: readonly PickerCandidate[];
  searchValue: string;
  onSearchChange: (value: string) => void;
  onSelect: (id: string) => void;
  disabled?: boolean;
};

function ReferencePicker({
  id,
  label,
  selectedId,
  excludeId,
  candidates,
  searchValue,
  onSearchChange,
  onSelect,
  disabled,
}: ReferencePickerProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} eyebrow>
        {label}
      </Label>
      <div className="relative">
        <Search
          size={13}
          strokeWidth={1.75}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
        />
        <Input
          id={`${id}-filter`}
          value={searchValue}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Filter references…"
          className="pl-8"
          disabled={disabled}
        />
      </div>
      <select
        id={id}
        value={selectedId}
        onChange={(event) => onSelect(event.target.value)}
        disabled={disabled}
        className="h-9 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[12px] text-text-primary transition-colors duration-150 focus-visible:border-accent-primary disabled:opacity-50"
      >
        <option value="">Select a reference…</option>
        {candidates.map((item) => {
          const isExcluded = item.id === excludeId;
          const badge = item.zoteroKey
            ? item.zoteroDeleted
              ? `[${item.zoteroKey} · Trashed]`
              : `[${item.zoteroKey}]`
            : "[Local only]";
          const yearSuffix = item.year ? ` (${item.year})` : "";
          return (
            <option key={item.id} value={item.id} disabled={isExcluded}>
              {item.title}
              {yearSuffix} — {badge}
            </option>
          );
        })}
      </select>
    </div>
  );
}

type MergeDuplicatesModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCandidates: readonly PickerCandidate[];
  onMerged: () => void | Promise<void>;
};

export function MergeDuplicatesModal(props: MergeDuplicatesModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <MergeDuplicatesModalBody {...props} />;
}

function MergeDuplicatesModalBody({
  open,
  onOpenChange,
  initialCandidates,
  onMerged,
}: MergeDuplicatesModalProps) {
  const [keepId, setKeepId] = useState("");
  const [duplicateId, setDuplicateId] = useState("");
  const [keepSearch, setKeepSearch] = useState("");
  const [dupSearch, setDupSearch] = useState("");
  const [keepOptions, setKeepOptions] = useState<PickerCandidate[]>(() => [...initialCandidates]);
  const [dupOptions, setDupOptions] = useState<PickerCandidate[]>(() => [...initialCandidates]);

  const [preview, setPreview] = useState<MergePreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);

  const [confirmedBothActive, setConfirmedBothActive] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void api.reference.listLibrary
        .query({ limit: 50, offset: 0, search: keepSearch.trim() || undefined, facet: "all" })
        .then((res) => {
          if (!active) return;
          setKeepOptions((prev) => {
            const selected = prev.find((item) => item.id === keepId);
            const map = new Map<string, PickerCandidate>();
            if (selected) map.set(selected.id, selected);
            for (const item of res.items) map.set(item.id, item);
            return Array.from(map.values());
          });
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [keepSearch, keepId]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      void api.reference.listLibrary
        .query({ limit: 50, offset: 0, search: dupSearch.trim() || undefined, facet: "all" })
        .then((res) => {
          if (!active) return;
          setDupOptions((prev) => {
            const selected = prev.find((item) => item.id === duplicateId);
            const map = new Map<string, PickerCandidate>();
            if (selected) map.set(selected.id, selected);
            for (const item of res.items) map.set(item.id, item);
            return Array.from(map.values());
          });
        })
        .catch(() => {});
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [dupSearch, duplicateId]);

  const fetchPreview = useCallback(async (nextKeepId: string, nextDupId: string) => {
    if (!nextKeepId || !nextDupId || nextKeepId === nextDupId) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const result = await api.reference.previewMerge.query({
        keepId: nextKeepId,
        duplicateId: nextDupId,
      });
      setPreview(result);
    } catch (err) {
      setPreview(null);
      setPreviewError(extractErrorMessage(err, "Could not load merge preview."));
    } finally {
      setPreviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!keepId || !duplicateId || keepId === duplicateId) {
      return;
    }
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const result = await api.reference.previewMerge.query({
          keepId,
          duplicateId,
        });
        if (active) setPreview(result);
      } catch (err) {
        if (active) {
          setPreview(null);
          setPreviewError(extractErrorMessage(err, "Could not load merge preview."));
        }
      } finally {
        if (active) setPreviewLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [keepId, duplicateId]);

  function handleSelectKeep(nextId: string) {
    setKeepId(nextId);
    if (!nextId || !duplicateId || nextId === duplicateId) {
      setPreview(null);
      setPreviewError(null);
    }
    setConfirmedBothActive(false);
    setStaleNotice(null);
    setMergeError(null);
  }

  function handleSelectDuplicate(nextId: string) {
    setDuplicateId(nextId);
    if (!keepId || !nextId || keepId === nextId) {
      setPreview(null);
      setPreviewError(null);
    }
    setConfirmedBothActive(false);
    setStaleNotice(null);
    setMergeError(null);
  }

  function handleSwap() {
    const prevKeep = keepId;
    const prevDup = duplicateId;
    setKeepId(prevDup);
    setDuplicateId(prevKeep);
    setConfirmedBothActive(false);
    setStaleNotice(null);
    setMergeError(null);

    const prevKeepList = keepOptions;
    const prevDupList = dupOptions;
    setKeepOptions(prevDupList);
    setDupOptions(prevKeepList);
  }

  async function handleMerge() {
    if (!preview || merging) return;
    if (preview.guardTier === "confirm_both_active" && !confirmedBothActive) return;

    setMerging(true);
    setMergeError(null);
    setStaleNotice(null);
    try {
      const result = await api.reference.merge.mutate({
        keepId: preview.keep.id,
        duplicateId: preview.duplicate.id,
        expectedKeepUpdatedAt: preview.expectedKeepUpdatedAt,
        expectedDuplicateUpdatedAt: preview.expectedDuplicateUpdatedAt,
        expectedGuardTier: preview.expectedGuardTier,
        confirmActiveZoteroDuplicate:
          preview.guardTier === "confirm_both_active" ? confirmedBothActive : undefined,
      });
      toast.success(
        `Merged references (${result.papersMoved} moved, ${result.papersCombined} combined).`,
      );
      await onMerged();
      onOpenChange(false);
    } catch (err) {
      if (isConflictError(err)) {
        setConfirmedBothActive(false);
        setStaleNotice(
          "One of the selected references changed after this preview was loaded. Review the updated preview below before merging.",
        );
        await fetchPreview(keepId, duplicateId);
      } else {
        setMergeError(extractErrorMessage(err, "Could not merge references."));
      }
    } finally {
      setMerging(false);
    }
  }

  const requiresConfirm = preview?.guardTier === "confirm_both_active";
  const canSubmit = Boolean(preview && !previewLoading && !merging && (!requiresConfirm || confirmedBothActive));

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (merging && !nextOpen) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent size="lg" showCloseButton={!merging}>
        <DialogHeader>
          <DialogTitle>Merge Duplicate References</DialogTitle>
          <DialogDescription>
            Move and combine all linked paper records, SOTA cells, tags, and local PDF paths from the duplicate into the reference you want to keep.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-[1fr_auto_1fr]">
            <ReferencePicker
              id="merge-keep-select"
              label="Keep (Primary)"
              selectedId={keepId}
              excludeId={duplicateId}
              candidates={keepOptions}
              searchValue={keepSearch}
              onSearchChange={setKeepSearch}
              onSelect={handleSelectKeep}
              disabled={merging}
            />

            <div className="flex justify-center md:pb-0.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={merging || (!keepId && !duplicateId)}
                onClick={handleSwap}
                aria-label="Swap Keep and Duplicate"
              >
                <ArrowLeftRight size={13} strokeWidth={1.75} aria-hidden="true" />
                Swap ⇄
              </Button>
            </div>

            <ReferencePicker
              id="merge-duplicate-select"
              label="Duplicate (Will Be Removed)"
              selectedId={duplicateId}
              excludeId={keepId}
              candidates={dupOptions}
              searchValue={dupSearch}
              onSearchChange={setDupSearch}
              onSelect={handleSelectDuplicate}
              disabled={merging}
            />
          </div>

          {staleNotice && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-status-pending-text/40 bg-status-pending-fill px-3.5 py-2.5 text-[12px] text-status-pending-text"
            >
              <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
              <p>{staleNotice}</p>
            </div>
          )}

          {previewLoading && (
            <div className="space-y-2.5 rounded-md border border-border-hairline bg-bg-canvas p-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          )}

          {previewError && (
            <p
              role="alert"
              className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
            >
              {previewError}
            </p>
          )}

          {preview && !previewLoading && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-border-hairline bg-bg-canvas p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="eyebrow text-accent-primary">Keep</span>
                    <StatusPill variant={preview.keep.zoteroKey ? (preview.keep.zoteroDeleted ? "danger" : "done") : "neutral"}>
                      {preview.keep.zoteroKey
                        ? preview.keep.zoteroDeleted
                          ? `${preview.keep.zoteroKey} · Trashed`
                          : preview.keep.zoteroKey
                        : "Local only"}
                    </StatusPill>
                  </div>
                  <p className="mt-1.5 font-medium text-text-primary">{preview.keep.title}</p>
                  <p className="mt-0.5 text-text-muted">
                    {formatAuthors(preview.keep.authors)}
                    {preview.keep.year ? ` · ${preview.keep.year}` : ""}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-text-muted">
                    {preview.keep.linkedPaperCount} linked{" "}
                    {preview.keep.linkedPaperCount === 1 ? "paper" : "papers"}
                    {preview.keep.hasLocalPdf ? " · Has PDF" : ""}
                  </p>
                </div>

                <div className="rounded-md border border-border-hairline bg-bg-canvas p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="eyebrow text-status-danger-text">Duplicate</span>
                    <StatusPill variant={preview.duplicate.zoteroKey ? (preview.duplicate.zoteroDeleted ? "danger" : "done") : "neutral"}>
                      {preview.duplicate.zoteroKey
                        ? preview.duplicate.zoteroDeleted
                          ? `${preview.duplicate.zoteroKey} · Trashed`
                          : preview.duplicate.zoteroKey
                        : "Local only"}
                    </StatusPill>
                  </div>
                  <p className="mt-1.5 font-medium text-text-primary">{preview.duplicate.title}</p>
                  <p className="mt-0.5 text-text-muted">
                    {formatAuthors(preview.duplicate.authors)}
                    {preview.duplicate.year ? ` · ${preview.duplicate.year}` : ""}
                  </p>
                  <p className="mt-1.5 font-mono text-[11px] text-text-muted">
                    {preview.duplicate.linkedPaperCount} linked{" "}
                    {preview.duplicate.linkedPaperCount === 1 ? "paper" : "papers"}
                    {preview.duplicate.hasLocalPdf ? " · Has PDF" : ""}
                  </p>
                </div>
              </div>

              {preview.transfersZoteroIdentity && (
                <div
                  data-zotero-transfer-notice
                  className="flex items-start gap-2.5 rounded-md border border-accent-primary/40 bg-accent-wash px-3.5 py-3 text-[12px]"
                >
                  <Info
                    size={15}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="mt-0.5 shrink-0 text-accent-primary"
                  />
                  <div className="space-y-1">
                    <p className="font-medium text-text-primary">
                      Zotero identity transfers to Keep
                    </p>
                    <p className="text-text-muted">
                      Because Keep is local-only and Duplicate holds the active Zotero item (
                      <span className="font-mono text-text-primary">{preview.duplicate.zoteroKey}</span>
                      ), merging will transfer{" "}
                      <span className="font-mono text-[11px]">zoteroKey</span>,{" "}
                      <span className="font-mono text-[11px]">zoteroUrl</span>,{" "}
                      <span className="font-mono text-[11px]">zoteroVersion</span>, and{" "}
                      <span className="font-mono text-[11px]">zoteroCollectionKeys</span> to Keep so future syncs cannot recreate the duplicate.
                    </p>
                  </div>
                </div>
              )}

              <div className="rounded-md border border-border-hairline bg-bg-canvas p-3.5 text-[12px]">
                <p className="eyebrow text-text-muted">Merged outcome</p>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <p className="text-[11px] text-text-muted">Resulting Zotero key</p>
                    <p className="font-mono text-[12px] text-text-primary">
                      {preview.mergedSummary.resultingZoteroKey ?? "Local only"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Papers moved</p>
                    <p className="font-mono text-[12px] text-text-primary">
                      {preview.mergedSummary.papersMoved}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Papers combined</p>
                    <p className="font-mono text-[12px] text-text-primary">
                      {preview.mergedSummary.papersCombined}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-text-muted">Local PDF</p>
                    <p className="font-mono text-[12px] text-text-primary">
                      {preview.mergedSummary.localPdfPreserved ? "Preserved" : "None"}
                    </p>
                  </div>
                </div>

                {preview.mergedSummary.tags.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-text-muted">Tags:</span>
                    {preview.mergedSummary.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded border border-border-hairline bg-bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text-muted"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {preview.paperDiffs.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-border-hairline pt-2.5">
                    <p className="text-[11px] font-medium text-text-muted">Affected papers</p>
                    <ul className="space-y-1">
                      {preview.paperDiffs.map((diff) => (
                        <li
                          key={diff.paperId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded bg-bg-surface px-2.5 py-1.5"
                        >
                          <span className="truncate font-medium text-text-primary">
                            {diff.paperTitle}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <StatusPill variant={diff.action === "combine" ? "pending" : "accent"}>
                              {diff.action === "combine" ? "Combine links & SOTA" : "Move link"}
                            </StatusPill>
                            {diff.inSotaTable && <StatusPill variant="done">In SOTA</StatusPill>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {requiresConfirm ? (
                <div
                  role="alert"
                  className="space-y-2.5 rounded-md border border-status-pending-text/40 bg-status-pending-fill p-3.5 text-[12px]"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle
                      size={15}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-status-pending-text"
                    />
                    <div>
                      <p className="font-semibold text-status-pending-text">
                        Both items are active in Zotero
                      </p>
                      <p className="mt-0.5 text-text-muted">
                        If the duplicate is still active in your Zotero library, the next sync will re-import it as a separate entry. Merge or trash the duplicate in Zotero first.
                      </p>
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-[12px] font-medium text-text-primary">
                    <input
                      type="checkbox"
                      checked={confirmedBothActive}
                      onChange={(event) => setConfirmedBothActive(event.target.checked)}
                      disabled={merging}
                      className="size-4 rounded border-border-hairline accent-accent-primary"
                    />
                    <span>I already merged or trashed the duplicate in Zotero</span>
                  </label>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-md border border-border-hairline bg-status-done-fill px-3 py-2 text-[12px] text-status-done-text">
                  <CheckCircle2 size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                  <span>Direct merge ready — no active Zotero duplicate conflict.</span>
                </div>
              )}
            </div>
          )}

          {mergeError && (
            <p
              role="alert"
              className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
            >
              {mergeError}
            </p>
          )}
        </DialogBody>

        <DialogFooter>
          <Button
            variant="secondary"
            size="sm"
            disabled={merging}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={!canSubmit}
            onClick={() => void handleMerge()}
          >
            {merging ? "Merging…" : "Merge References"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
