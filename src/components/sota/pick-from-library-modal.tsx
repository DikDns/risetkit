"use client";

import { Search } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/papers/paper-constants";
import { formatAuthorsList, type LibraryRefItem } from "@/components/sota/sota-types";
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
import { Skeleton } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

export type PickFromLibraryModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  linkedReferenceIds: readonly string[];
  onLinked: () => Promise<void>;
};

export function PickFromLibraryModal(props: PickFromLibraryModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <PickFromLibraryModalBody key={props.paperId} {...props} />;
}

function PickFromLibraryModalBody({
  open,
  onOpenChange,
  paperId,
  linkedReferenceIds,
  onLinked,
}: PickFromLibraryModalProps) {
  const searchInputId = useId();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<LibraryRefItem[]>([]);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [linking, setLinking] = useState(false);

  const linkedSet = useMemo(() => new Set(linkedReferenceIds), [linkedReferenceIds]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    const query = debouncedSearch;
    void api.reference.listLibrary
      .query({ limit: 50, offset: 0, facet: "all", search: query || undefined })
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setLoadedQuery(query);
      })
      .catch((error: unknown) => {
        if (active) {
          toast.error(extractErrorMessage(error, "Could not search library."));
          setLoadedQuery(query);
        }
      });
    return () => {
      active = false;
    };
  }, [debouncedSearch]);

  const loading = loadedQuery !== debouncedSearch;
  const availableItems = useMemo(
    () => items.filter((item) => !linkedSet.has(item.id)),
    [items, linkedSet],
  );

  function toggleSelection(referenceId: string) {
    setSelectedIds((prev) =>
      prev.includes(referenceId)
        ? prev.filter((id) => id !== referenceId)
        : [...prev, referenceId],
    );
  }

  async function handleLinkSelected() {
    if (selectedIds.length === 0 || linking) return;
    setLinking(true);
    try {
      for (const referenceId of selectedIds) {
        await api.reference.link.mutate({
          paperId,
          referenceId,
        });
      }
      toast.success(
        `Linked ${selectedIds.length} reference${selectedIds.length === 1 ? "" : "s"}`,
      );
      await onLinked();
      onOpenChange(false);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not link selected references."));
    } finally {
      setLinking(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !linking && onOpenChange(next)}>
      <DialogContent size="lg" showCloseButton={!linking}>
        <DialogHeader>
          <DialogTitle>Pick from Reference Library</DialogTitle>
          <DialogDescription>
            Link existing references from your global Reference Library to this paper.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3">
          <div className="relative">
            <Search
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
            />
            <Input
              id={searchInputId}
              aria-label="Search library references"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, authors, DOI, venue, or tag…"
              className="pl-8"
              autoFocus
            />
          </div>

          <div className="max-h-80 overflow-y-auto rounded-md border border-border-hairline bg-bg-canvas">
            {loading ? (
              <div className="space-y-2 p-3">
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            ) : availableItems.length === 0 ? (
              <p className="p-6 text-center text-[12px] text-text-muted">
                {items.length === 0
                  ? "No matching references in your library."
                  : "All matching references are already linked to this paper."}
              </p>
            ) : (
              <ul className="divide-y divide-border-hairline">
                {availableItems.map((item) => {
                  const checked = selectedIds.includes(item.id);
                  return (
                    <li key={item.id}>
                      <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-accent-wash/40">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelection(item.id)}
                          disabled={linking}
                          className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px]/[1.35] font-medium text-text-primary">
                              {item.title}
                            </span>
                            {!item.zoteroKey && <StatusPill variant="neutral">Local only</StatusPill>}
                          </div>
                          <p className="text-[12px] text-text-muted">
                            {formatAuthorsList(item.authors)}
                            {item.year ? ` (${item.year})` : ""}
                            {item.venue ? ` · ${item.venue}` : ""}
                          </p>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogBody>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={linking}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={linking || selectedIds.length === 0}
            onClick={() => void handleLinkSelected()}
          >
            {linking
              ? "Linking…"
              : `Link selected${selectedIds.length > 0 ? ` (${selectedIds.length})` : ""}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
