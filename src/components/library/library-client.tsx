"use client";

import {
  AppWindow,
  BookOpen,
  ExternalLink,
  GitMerge,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { AddReferenceModal } from "@/components/library/add-reference-modal";
import {
  DeleteReferenceDialog,
  type DeleteTarget,
} from "@/components/library/delete-reference-dialog";
import { EditReferenceDrawer } from "@/components/library/edit-reference-drawer";
import {
  extractErrorMessage,
  formatAuthors,
  formatItemTypeLabel,
  LIBRARY_FACET_OPTIONS,
  LIBRARY_PAGE_SIZE,
  type LibraryFacet,
  type LibraryItem,
  type LibraryListResult,
} from "@/components/library/helpers";
import { MergeDuplicatesModal } from "@/components/library/merge-duplicates-modal";
import { SearchZoteroModal } from "@/components/library/search-zotero-modal";
import { SyncCollectionDialog } from "@/components/library/sync-collection-dialog";
import { TrashRemoteModal } from "@/components/library/trash-remote-modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { buildZoteroDesktopUrl, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

export type LibraryClientProps = {
  initialData: LibraryListResult;
  zoteroConnected: boolean;
};

export function LibraryClient({ initialData, zoteroConnected }: LibraryClientProps) {
  const searchId = useId();
  const [items, setItems] = useState<LibraryItem[]>(initialData.items);
  const [total, setTotal] = useState(initialData.total);
  const [hasMore, setHasMore] = useState(initialData.hasMore);
  const [facets, setFacets] = useState(initialData.facets);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [facet, setFacet] = useState<LibraryFacet>("all");
  const [filtering, setFiltering] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [drawerRefId, setDrawerRefId] = useState<string | null>(null);
  const [drawerRefreshSignal, setDrawerRefreshSignal] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [searchZoteroOpen, setSearchZoteroOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [trashTarget, setTrashTarget] = useState<{
    id: string;
    title: string;
    zoteroKey: string;
  } | null>(null);

  const hasMountedRef = useRef(false);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchFirstPage = useCallback(
    async (nextSearch: string, nextFacet: LibraryFacet) => {
      const reqId = ++requestSeqRef.current;
      try {
        const result = await api.reference.listLibrary.query({
          limit: LIBRARY_PAGE_SIZE,
          offset: 0,
          facet: nextFacet,
          search: nextSearch || undefined,
        });
        if (requestSeqRef.current !== reqId) return;
        setItems(result.items);
        setTotal(result.total);
        setHasMore(result.hasMore);
        setFacets(result.facets);
      } catch (err) {
        if (requestSeqRef.current !== reqId) return;
        toast.error(extractErrorMessage(err, "Could not load references."));
      } finally {
        if (requestSeqRef.current === reqId) {
          setFiltering(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setFiltering(true);
      await fetchFirstPage(debouncedSearch, facet);
    });
    return () => {
      active = false;
    };
  }, [debouncedSearch, facet, fetchFirstPage]);

  const refreshLibrary = useCallback(async () => {
    setFiltering(true);
    await fetchFirstPage(debouncedSearch, facet);
    setDrawerRefreshSignal((prev) => prev + 1);
  }, [debouncedSearch, facet, fetchFirstPage]);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const result = await api.reference.listLibrary.query({
        limit: LIBRARY_PAGE_SIZE,
        offset: items.length,
        facet,
        search: debouncedSearch || undefined,
      });
      setItems((prev) => {
        const existingIds = new Set(prev.map((row) => row.id));
        const appended = result.items.filter((row) => !existingIds.has(row.id));
        return [...prev, ...appended];
      });
      setTotal(result.total);
      setHasMore(result.hasMore);
      setFacets(result.facets);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not load more references."));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-[1280px] space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[22px]/[1.18] font-bold tracking-[-0.03em] text-text-primary">
            Reference Library
          </h1>
          <span className="font-mono text-[12px] text-text-muted tabular-nums">
            {facets.all} {facets.all === 1 ? "reference" : "references"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setSearchZoteroOpen(true)}>
            <Search size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Search Zotero</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setSyncOpen(true)}>
            <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Sync Collection</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setMergeOpen(true)}>
            <GitMerge size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Merge Duplicates</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
            <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Add Reference</span>
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search
            size={14}
            strokeWidth={1.75}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
          />
          <Input
            id={searchId}
            aria-label="Search references"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search title, authors, DOI, venue, or tag…"
            className="pr-8 pl-8"
          />
          {searchInput.length > 0 && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchInput("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-text-muted hover:text-text-primary"
            >
              <X size={13} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Library facets">
          {LIBRARY_FACET_OPTIONS.map((option) => {
            const active = facet === option.value;
            const count = facets[option.value];
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFacet(option.value)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-medium transition-colors duration-150",
                  active
                    ? "border-accent-primary/40 bg-accent-wash text-accent-primary"
                    : "border-border-hairline bg-bg-surface text-text-muted hover:text-text-primary",
                )}
              >
                <span>{option.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-80">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {filtering && items.length === 0 ? (
        <div className="space-y-2 rounded-md border border-border-hairline bg-bg-surface p-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={18} strokeWidth={1.75} aria-hidden="true" />}
          title={
            debouncedSearch || facet !== "all"
              ? "No references match your filters"
              : "Your Reference Library is empty"
          }
          description={
            debouncedSearch || facet !== "all"
              ? "Try clearing your search or switching to All references."
              : "Sync a Zotero collection, import items from Zotero Search, or add a local reference manually."
          }
          action={
            debouncedSearch || facet !== "all" ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setFacet("all");
                }}
              >
                Reset filters
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Add Reference</span>
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-md border border-border-hairline bg-bg-surface">
            <table className="w-full min-w-[780px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-border-hairline bg-bg-canvas/60 text-text-muted">
                  <th className="px-4 py-2.5 font-medium">Reference</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Quick Links</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {items.map((item) => {
                  const safeWebUrl = toSafeExternalUrl(item.zoteroUrl);
                  const desktopUrl = buildZoteroDesktopUrl(item.zoteroKey);
                  return (
                    <tr
                      key={item.id}
                      className="align-top transition-colors hover:bg-bg-canvas/40"
                    >
                      <td className="px-4 py-3">
                        <div className="max-w-xl space-y-1">
                          <button
                            type="button"
                            onClick={() => setDrawerRefId(item.id)}
                            className="text-left text-[13px]/[1.35] font-semibold text-text-primary transition-colors hover:text-accent-primary"
                          >
                            {item.title}
                          </button>
                          <p className="text-[12px] text-text-muted">
                            {formatAuthors(item.authors)}
                            {item.year ? ` (${item.year})` : ""}
                            {item.venue ? ` · ${item.venue}` : ""}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-text-muted">
                            <span>{formatItemTypeLabel(item.itemType)}</span>
                            {item.doi && <span>· DOI: {item.doi}</span>}
                            {item.zoteroKey && <span>· {item.zoteroKey}</span>}
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.zoteroDeleted && (
                            <StatusPill variant="danger">Trashed in Zotero</StatusPill>
                          )}
                          {item.locallyModifiedAt && (
                            <StatusPill variant="pending">Modified locally</StatusPill>
                          )}
                          {!item.zoteroKey && <StatusPill variant="neutral">Local only</StatusPill>}
                          <StatusPill variant={item.linkedPaperCount > 0 ? "done" : "neutral"}>
                            {item.linkedPaperCount}{" "}
                            {item.linkedPaperCount === 1 ? "paper" : "papers"}
                          </StatusPill>
                        </div>
                      </td>

                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {safeWebUrl && (
                            <a
                              href={safeWebUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-6 items-center gap-1 rounded border border-border-hairline bg-bg-canvas px-2 text-[11px] font-medium text-text-primary transition-colors hover:bg-accent-wash"
                            >
                              <span>Web</span>
                              <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
                            </a>
                          )}
                          {desktopUrl && (
                            <a
                              href={desktopUrl}
                              className="inline-flex h-6 items-center gap-1 rounded border border-border-hairline bg-bg-canvas px-2 text-[11px] font-medium text-text-primary transition-colors hover:bg-accent-wash"
                            >
                              <AppWindow size={11} strokeWidth={1.75} aria-hidden="true" />
                              <span>Desktop</span>
                            </a>
                          )}
                          {item.localPdfPath && (
                            <CopyButton
                              value={item.localPdfPath}
                              label="PDF"
                              copiedLabel="PDF copied"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                            />
                          )}
                          {!safeWebUrl && !desktopUrl && !item.localPdfPath && (
                            <span className="text-[11px] text-text-muted">—</span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setDrawerRefId(item.id)}
                            aria-label={`Edit "${item.title}"`}
                          >
                            <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setDeleteTarget({
                                id: item.id,
                                title: item.title,
                                zoteroKey: item.zoteroKey,
                              })
                            }
                            aria-label={`Delete "${item.title}"`}
                            className="text-status-danger-text hover:bg-status-danger-fill hover:text-status-danger-text"
                          >
                            <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                            <span>Delete</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-text-muted">
            <span className="font-mono tabular-nums">
              Showing {items.length} of {total}
            </span>
            {hasMore && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
              >
                {loadingMore ? "Loading…" : "Load more"}
              </Button>
            )}
          </div>
        </div>
      )}

      <EditReferenceDrawer
        referenceId={drawerRefId}
        zoteroConnected={zoteroConnected}
        refreshSignal={drawerRefreshSignal}
        onClose={() => setDrawerRefId(null)}
        onUpdated={refreshLibrary}
        onRequestTrash={(target) => setTrashTarget(target)}
      />

      <AddReferenceModal
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={refreshLibrary}
      />

      <SearchZoteroModal
        open={searchZoteroOpen}
        onOpenChange={setSearchZoteroOpen}
        zoteroConnected={zoteroConnected}
        onImported={refreshLibrary}
      />

      <SyncCollectionDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        zoteroConnected={zoteroConnected}
        onSynced={refreshLibrary}
      />

      <MergeDuplicatesModal
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        initialCandidates={items}
        onMerged={refreshLibrary}
      />

      <DeleteReferenceDialog
        target={deleteTarget}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeleteTarget(null);
        }}
        onDeleted={refreshLibrary}
      />

      <TrashRemoteModal
        open={trashTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setTrashTarget(null);
        }}
        reference={trashTarget}
        onTrashed={refreshLibrary}
      />
    </div>
  );
}
