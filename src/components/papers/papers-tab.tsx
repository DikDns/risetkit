"use client";

import { ExternalLink, FileText, FolderGit2, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  PAPER_STATUS_LABELS,
  PAPER_STATUS_VARIANTS,
  PAPER_STATUSES,
  PAPER_TYPE_LABELS,
  PAPER_TYPES,
  SELECT_FIELD_CLASS,
  type PaperStatus,
  type PaperType,
} from "@/components/papers/paper-constants";
import { PaperFormModal, type EditablePaperSummary } from "@/components/papers/paper-form-modal";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { formatOpenProviderLabel, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

export type PaperListItem = Awaited<ReturnType<typeof api.paper.list.query>>[number];

export type PapersTabProps = {
  researchId: string;
  researchSlug: string;
  defaultZoteroCollectionName?: string | null;
  initialPapers?: readonly PaperListItem[];
  onPapersChange?: (papers: readonly PaperListItem[] | undefined) => void;
};

export function PapersTab({
  researchId,
  researchSlug,
  defaultZoteroCollectionName,
  initialPapers,
  onPapersChange,
}: PapersTabProps) {
  const initialKey = `${researchId}:all:all`;
  const [typeFilter, setTypeFilter] = useState<PaperType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<PaperStatus | "all">("all");
  const [papers, setPapers] = useState<PaperListItem[]>(() =>
    initialPapers ? [...initialPapers] : [],
  );
  const [loadedKey, setLoadedKey] = useState(() => (initialPapers ? initialKey : ""));
  const [prevInitial, setPrevInitial] = useState({ researchId, initialPapers });
  if (
    prevInitial.researchId !== researchId ||
    prevInitial.initialPapers !== initialPapers
  ) {
    const researchChanged = prevInitial.researchId !== researchId;
    setPrevInitial({ researchId, initialPapers });
    if (researchChanged) {
      setTypeFilter("all");
      setStatusFilter("all");
      setPapers(initialPapers ? [...initialPapers] : []);
      setLoadedKey(initialPapers ? initialKey : "");
    } else if (initialPapers && typeFilter === "all" && statusFilter === "all") {
      setPapers([...initialPapers]);
      setLoadedKey(initialKey);
    }
  }
  const [manualLoading, setManualLoading] = useState(false);
  const [error, setError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editingPaper, setEditingPaper] = useState<EditablePaperSummary | null>(null);
  const [deletingPaper, setDeletingPaper] = useState<PaperListItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const queryKey = `${researchId}:${typeFilter}:${statusFilter}`;
  const loading = manualLoading || loadedKey !== queryKey;

  const loadPapers = useCallback(async () => {
    setManualLoading(true);
    setError("");
    const isUnfiltered = typeFilter === "all" && statusFilter === "all";
    try {
      const items = await api.paper.list.query({
        researchId,
        ...(typeFilter !== "all" ? { type: typeFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      });
      setPapers(items);
      setLoadedKey(`${researchId}:${typeFilter}:${statusFilter}`);
      onPapersChange?.(isUnfiltered ? items : undefined);
    } catch (cause) {
      setError(extractErrorMessage(cause, "Could not load papers."));
    } finally {
      setManualLoading(false);
    }
  }, [onPapersChange, researchId, statusFilter, typeFilter]);

  useEffect(() => {
    const key = `${researchId}:${typeFilter}:${statusFilter}`;
    if (loadedKey === key) return;
    let active = true;
    const isUnfiltered = typeFilter === "all" && statusFilter === "all";
    void api.paper.list
      .query({
        researchId,
        ...(typeFilter !== "all" ? { type: typeFilter } : {}),
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      })
      .then((items) => {
        if (!active) return;
        setPapers(items);
        setError("");
        setLoadedKey(key);
        if (isUnfiltered) {
          onPapersChange?.(items);
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(extractErrorMessage(cause, "Could not load papers."));
        setLoadedKey(key);
      });
    return () => {
      active = false;
    };
  }, [loadedKey, onPapersChange, researchId, statusFilter, typeFilter]);

  function openCreateModal() {
    setEditingPaper(null);
    setFormOpen(true);
  }

  function openEditModal(item: PaperListItem) {
    setEditingPaper({
      id: item.id,
      title: item.title,
      type: item.type,
      status: item.status,
      docUrl: item.docUrl,
      zoteroCollectionKey: item.zoteroCollectionKey,
      zoteroCollectionName: item.zoteroCollectionName,
    });
    setFormOpen(true);
  }

  async function confirmDelete() {
    if (!deletingPaper) return;
    setDeleteLoading(true);
    try {
      await api.paper.delete.mutate({ id: deletingPaper.id });
      toast.success(`Deleted "${deletingPaper.title}".`);
      setDeletingPaper(null);
      await loadPapers();
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not delete paper."));
    } finally {
      setDeleteLoading(false);
    }
  }

  const hasFilters = typeFilter !== "all" || statusFilter !== "all";

  return (
    <section className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-rule px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter papers by type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as PaperType | "all")}
            className={SELECT_FIELD_CLASS}
          >
            <option value="all">All types</option>
            {PAPER_TYPES.map((paperType) => (
              <option key={paperType} value={paperType}>
                {PAPER_TYPE_LABELS[paperType]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter papers by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as PaperStatus | "all")}
            className={SELECT_FIELD_CLASS}
          >
            <option value="all">All statuses</option>
            {PAPER_STATUSES.map((paperStatus) => (
              <option key={paperStatus} value={paperStatus}>
                {PAPER_STATUS_LABELS[paperStatus]}
              </option>
            ))}
          </select>

          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setTypeFilter("all");
                setStatusFilter("all");
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        <Button variant="primary" size="md" onClick={openCreateModal}>
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>New Paper</span>
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-status-danger-border bg-status-danger-fill px-3.5 py-2.5 text-[12px] text-status-danger-text"
        >
          <span>{error}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadPapers()}>
            Retry
          </Button>
        </div>
      )}

      {loading ? (
        <div className="divide-y divide-border-rule border-b border-border-rule">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
              <div className="space-y-2">
                <Skeleton className="h-4 w-64" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-7 w-24" />
            </div>
          ))}
        </div>
      ) : papers.length === 0 ? (
        <div className="p-4 sm:p-6">
        {hasFilters ? (
          <EmptyState
            icon={<FileText size={16} strokeWidth={1.75} />}
            title="No matching papers"
            description="No papers match the current type and status filters."
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setTypeFilter("all");
                  setStatusFilter("all");
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={<FileText size={16} strokeWidth={1.75} />}
            eyebrow="Papers & SOTA"
            title="No papers yet"
            description="Add a thesis, proposal, journal article, or conference paper to curate references and synthesize a SOTA comparison table."
            action={
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>New Paper</span>
              </Button>
            }
          />
        )}
        </div>
      ) : (
        <div className="divide-y divide-border-rule border-b border-border-rule bg-bg-workplane">
          {papers.map((item) => {
            const safeDocUrl = toSafeExternalUrl(item.docUrl);
            const paperHref = `/research/${encodeURIComponent(researchSlug)}/papers/${encodeURIComponent(item.id)}`;
            const collectionLabel = item.zoteroCollectionKey
              ? `Override: ${item.zoteroCollectionName ?? item.zoteroCollectionKey}`
              : defaultZoteroCollectionName
                ? `Inherited: ${defaultZoteroCollectionName}`
                : null;

            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-bg-workplane-subtle sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={paperHref}
                      className="truncate text-[14px]/[1.35] font-semibold tracking-[-0.01em] text-text-primary transition-colors hover:text-accent-primary"
                    >
                      {item.title}
                    </Link>
                    <StatusPill variant="neutral">{PAPER_TYPE_LABELS[item.type]}</StatusPill>
                    <StatusPill variant={PAPER_STATUS_VARIANTS[item.status]}>
                      {PAPER_STATUS_LABELS[item.status]}
                    </StatusPill>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]/[1.4] text-text-muted">
                    <span className="tabular-nums">
                      {item.refCount} {item.refCount === 1 ? "ref" : "refs"}, {item.sotaCount} in SOTA
                    </span>

                    {collectionLabel && (
                      <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                        <FolderGit2 size={12} strokeWidth={1.75} aria-hidden="true" />
                        <span className="truncate">{collectionLabel}</span>
                      </span>
                    )}

                    {safeDocUrl && (
                      <a
                        href={safeDocUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-accent-primary hover:underline"
                      >
                        <span>{formatOpenProviderLabel(safeDocUrl)}</span>
                        <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button variant="secondary" size="sm" asChild>
                    <Link href={paperHref}>Open Workspace</Link>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Edit ${item.title}`}
                    title="Edit paper"
                    onClick={() => openEditModal(item)}
                  >
                    <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${item.title}`}
                    title="Delete paper"
                    className="enabled:hover:text-status-danger-text"
                    onClick={() => setDeletingPaper(item)}
                  >
                    <Trash2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PaperFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        researchId={researchId}
        defaultZoteroCollectionName={defaultZoteroCollectionName}
        paper={editingPaper}
        onSaved={loadPapers}
      />

      <ConfirmModal
        open={deletingPaper !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingPaper(null);
        }}
        title="Delete paper"
        description={
          deletingPaper
            ? `Remove "${deletingPaper.title}" and its SOTA table from this research project?`
            : undefined
        }
        confirmLabel="Delete Paper"
        variant="danger"
        loading={deleteLoading}
        onConfirm={confirmDelete}
      >
        <p className="text-[12px]/[1.45] text-text-muted">
          Deleting this paper permanently removes its SOTA entries and paper-reference links. Shared
          references stay intact in your Library and Zotero, and linked advising notes remain under
          this research project.
        </p>
      </ConfirmModal>
    </section>
  );
}
