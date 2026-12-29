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
import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import type { DeleteTarget } from "@/components/library/delete-reference-dialog";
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
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { buildZoteroDesktopUrl, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

const AddReferenceModal = dynamic(
  () => import("@/components/library/add-reference-modal").then((m) => m.AddReferenceModal),
  { ssr: false },
);
const DeleteReferenceDialog = dynamic(
  () => import("@/components/library/delete-reference-dialog").then((m) => m.DeleteReferenceDialog),
  { ssr: false },
);
const EditReferenceDrawer = dynamic(
  () => import("@/components/library/edit-reference-drawer").then((m) => m.EditReferenceDrawer),
  { ssr: false },
);
const MergeDuplicatesModal = dynamic(
  () => import("@/components/library/merge-duplicates-modal").then((m) => m.MergeDuplicatesModal),
  { ssr: false },
);
const SearchZoteroModal = dynamic(
  () => import("@/components/library/search-zotero-modal").then((m) => m.SearchZoteroModal),
  { ssr: false },
);
const SyncCollectionDialog = dynamic(
  () => import("@/components/library/sync-collection-dialog").then((m) => m.SyncCollectionDialog),
  { ssr: false },
);
const TrashRemoteModal = dynamic(
  () => import("@/components/library/trash-remote-modal").then((m) => m.TrashRemoteModal),
  { ssr: false },
);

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
  const [selectedRefId, setSelectedRefId] = useState<string | null>(
    initialData.items[0]?.id ?? null,
  );
  const [inspectorOpen, setInspectorOpen] = useState(true);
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

  const inspectedItem =
    items.find((item) => item.id === selectedRefId) ?? items[0] ?? null;

  return (
    <div className="flex flex-1 flex-col bg-bg-workplane">
      <header className="flex flex-col gap-3 border-b border-border-rule px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-[22px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
            Reference Library
          </h1>
          <span className="text-[12.5px] tabular-nums text-text-muted">
            {facets.all} {facets.all === 1 ? "reference" : "references"}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="hidden xl:inline-flex"
              onClick={() => setInspectorOpen((prev) => !prev)}
            >
              <span>{inspectorOpen ? "Hide inspector" : "Show inspector"}</span>
            </Button>
          )}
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

      <div className="flex flex-col gap-3 border-b border-border-rule px-4 py-2.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Library facets">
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
                  "inline-flex items-center gap-1.5 rounded-[3px] border px-2.5 py-1 text-[12.5px] font-medium transition-colors duration-120",
                  active
                    ? "border-border-rule bg-bg-frame text-text-primary"
                    : "border-transparent bg-transparent text-text-muted hover:bg-bg-frame hover:text-text-primary",
                )}
              >
                <span>{option.label}</span>
                <span className="text-[11.5px] tabular-nums text-text-muted">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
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
            placeholder="Search title, authors, DOI, venue, tag"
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
      </div>

      {filtering && items.length === 0 ? (
        <div className="space-y-2 p-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : items.length === 0 ? (
        <div className="p-4 sm:p-6">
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
        </div>
      ) : (
        <div className="flex min-w-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[740px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-border-rule bg-bg-workplane-subtle text-[12px] text-text-muted">
                    <th className="py-2.5 pr-3 pl-4 font-medium sm:pl-6">Reference</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Quick links</th>
                    <th className="py-2.5 pr-4 pl-3 text-right font-medium sm:pr-6">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-rule">
                  {items.map((item) => {
                    const safeWebUrl = toSafeExternalUrl(item.zoteroUrl);
                    const desktopUrl = buildZoteroDesktopUrl(item.zoteroKey);
                    const isSelected = inspectedItem?.id === item.id;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => setSelectedRefId(item.id)}
                        className={cn(
                          "cursor-pointer align-top transition-colors",
                          isSelected
                            ? "bg-accent-wash/60"
                            : "hover:bg-bg-workplane-subtle",
                        )}
                      >
                        <td className="py-3 pr-3 pl-4 sm:pl-6">
                          <div className="max-w-xl space-y-1">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedRefId(item.id);
                                setDrawerRefId(item.id);
                              }}
                              className="text-left text-[13.5px]/[1.35] font-medium text-text-primary transition-colors hover:text-accent-primary"
                            >
                              {item.title}
                            </button>
                            <p className="text-[12px] text-text-muted">
                              {formatAuthors(item.authors)}
                              {item.year ? ` (${item.year})` : ""}
                              {item.venue ? `, ${item.venue}` : ""}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11.5px] text-text-muted">
                              <span>{formatItemTypeLabel(item.itemType)}</span>
                              {item.doi && <span>DOI: {item.doi}</span>}
                              {item.zoteroKey && <span>{item.zoteroKey}</span>}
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

                        <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {safeWebUrl && (
                              <a
                                href={safeWebUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-6 items-center gap-1 rounded-[3px] border border-border-rule bg-bg-workplane px-2 text-[11.5px] font-medium text-text-primary transition-colors hover:bg-bg-frame"
                              >
                                <span>Web</span>
                                <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
                              </a>
                            )}
                            {desktopUrl && (
                              <a
                                href={desktopUrl}
                                className="inline-flex h-6 items-center gap-1 rounded-[3px] border border-border-rule bg-bg-workplane px-2 text-[11.5px] font-medium text-text-primary transition-colors hover:bg-bg-frame"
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
                                className="h-6 px-2 text-[11.5px]"
                              />
                            )}
                            {!safeWebUrl && !desktopUrl && !item.localPdfPath && (
                              <span className="text-[11.5px] text-text-muted">—</span>
                            )}
                          </div>
                        </td>

                        <td
                          className="py-3 pr-4 pl-3 text-right sm:pr-6"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setSelectedRefId(item.id);
                                setDrawerRefId(item.id);
                              }}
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

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-rule px-4 py-3 text-[12px] text-text-muted sm:px-6">
              <span className="tabular-nums">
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

          {inspectedItem && inspectorOpen && (
            <aside
              aria-label="Selected reference inspector"
              className="hidden w-[340px] shrink-0 flex-col border-l border-border-rule-strong bg-bg-workplane-subtle xl:flex"
            >
              <div className="flex items-start justify-between gap-2 border-b border-border-rule bg-bg-frame px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-text-primary">
                    {formatAuthors(inspectedItem.authors)}
                    {inspectedItem.year ? ` (${inspectedItem.year})` : ""}
                  </p>
                  <p className="truncate font-mono text-[11.5px] text-text-muted">
                    {inspectedItem.zoteroKey ?? "Local reference"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close inspector"
                  onClick={() => setInspectorOpen(false)}
                >
                  <X size={14} strokeWidth={1.75} aria-hidden="true" />
                </Button>
              </div>

              <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[12.5px]">
                <div className="space-y-1 border-b border-border-rule pb-3">
                  <p className="text-[11.5px] font-medium text-text-muted">Title</p>
                  <p className="font-medium text-text-primary">{inspectedItem.title}</p>
                </div>

                <div className="space-y-1 border-b border-border-rule pb-3">
                  <p className="text-[11.5px] font-medium text-text-muted">Publication</p>
                  <p className="text-text-primary">
                    {formatItemTypeLabel(inspectedItem.itemType)}
                    {inspectedItem.venue ? `, ${inspectedItem.venue}` : ""}
                  </p>
                </div>

                <div className="space-y-1 border-b border-border-rule pb-3">
                  <p className="text-[11.5px] font-medium text-text-muted">DOI</p>
                  <p className="break-all font-mono text-[12px] text-text-primary">
                    {inspectedItem.doi ?? "None"}
                  </p>
                </div>

                <div className="space-y-1 border-b border-border-rule pb-3">
                  <p className="text-[11.5px] font-medium text-text-muted">Local PDF path</p>
                  <p className="break-all font-mono text-[12px] text-text-muted">
                    {inspectedItem.localPdfPath ?? "Not attached"}
                  </p>
                </div>

                <div className="space-y-1 border-b border-border-rule pb-3">
                  <p className="text-[11.5px] font-medium text-text-muted">Linked papers</p>
                  <p className="tabular-nums text-text-primary">
                    {inspectedItem.linkedPaperCount}{" "}
                    {inspectedItem.linkedPaperCount === 1 ? "paper" : "papers"}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setDrawerRefId(inspectedItem.id)}
                  >
                    <Pencil size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>Edit metadata</span>
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      setDeleteTarget({
                        id: inspectedItem.id,
                        title: inspectedItem.title,
                        zoteroKey: inspectedItem.zoteroKey,
                      })
                    }
                  >
                    <Trash2 size={12} strokeWidth={1.75} aria-hidden="true" />
                    <span>Delete</span>
                  </Button>
                </div>
              </div>
            </aside>
          )}
        </div>
      )}

      {drawerRefId !== null && (
        <EditReferenceDrawer
          referenceId={drawerRefId}
          zoteroConnected={zoteroConnected}
          refreshSignal={drawerRefreshSignal}
          onClose={() => setDrawerRefId(null)}
          onUpdated={refreshLibrary}
          onRequestTrash={(target) => setTrashTarget(target)}
        />
      )}

      {addOpen && (
        <AddReferenceModal
          open={addOpen}
          onOpenChange={setAddOpen}
          onCreated={refreshLibrary}
        />
      )}

      {searchZoteroOpen && (
        <SearchZoteroModal
          open={searchZoteroOpen}
          onOpenChange={setSearchZoteroOpen}
          zoteroConnected={zoteroConnected}
          onImported={refreshLibrary}
        />
      )}

      {syncOpen && (
        <SyncCollectionDialog
          open={syncOpen}
          onOpenChange={setSyncOpen}
          zoteroConnected={zoteroConnected}
          onSynced={refreshLibrary}
        />
      )}

      {mergeOpen && (
        <MergeDuplicatesModal
          open={mergeOpen}
          onOpenChange={setMergeOpen}
          initialCandidates={items}
          onMerged={refreshLibrary}
        />
      )}

      {deleteTarget !== null && (
        <DeleteReferenceDialog
          target={deleteTarget}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setDeleteTarget(null);
          }}
          onDeleted={refreshLibrary}
        />
      )}

      {trashTarget !== null && (
        <TrashRemoteModal
          open={trashTarget !== null}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setTrashTarget(null);
          }}
          reference={trashTarget}
          onTrashed={refreshLibrary}
        />
      )}
    </div>
  );
}
