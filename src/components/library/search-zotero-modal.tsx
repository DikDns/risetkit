"use client";

import { Check, Download, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  formatAuthors,
  type RemoteSearchItem,
  type ZoteroCollectionSummary,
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
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

type SearchZoteroModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  zoteroConnected: boolean;
  onImported: () => void | Promise<void>;
};

export function SearchZoteroModal(props: SearchZoteroModalProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <SearchZoteroModalBody {...props} />;
}

function SearchZoteroModalBody({
  open,
  onOpenChange,
  zoteroConnected,
  onImported,
}: SearchZoteroModalProps) {
  const [query, setQuery] = useState("");
  const [collectionKey, setCollectionKey] = useState("");
  const [collections, setCollections] = useState<ZoteroCollectionSummary[]>([]);
  const [results, setResults] = useState<RemoteSearchItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [importingKeys, setImportingKeys] = useState<Record<string, boolean>>({});
  const [importedKeys, setImportedKeys] = useState<Record<string, "added" | "updated" | "existing">>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!zoteroConnected) return;
    let active = true;
    void api.zotero.listCollections
      .query()
      .then((res) => {
        if (active) setCollections(res.collections);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [zoteroConnected]);

  async function handleSearch(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError("Enter a title, author, or DOI to search Zotero.");
      return;
    }
    setSearching(true);
    setError(null);
    try {
      const response = await api.zotero.searchRemote.query({
        query: trimmed,
        collectionKey: collectionKey || undefined,
        limit: 20,
      });
      setResults(response.items);
      setHasSearched(true);
    } catch (err) {
      setError(extractErrorMessage(err, "Could not search Zotero."));
    } finally {
      setSearching(false);
    }
  }

  async function handleImport(item: RemoteSearchItem) {
    setImportingKeys((prev) => ({ ...prev, [item.zoteroKey]: true }));
    setError(null);
    try {
      const res = await api.zotero.importRemoteItem.mutate({
        zoteroKey: item.zoteroKey,
      });
      setImportedKeys((prev) => ({ ...prev, [item.zoteroKey]: res.status }));
      toast.success(
        res.status === "added"
          ? "Imported reference from Zotero."
          : res.status === "updated"
            ? "Updated cached reference from Zotero."
            : "Reference already up to date in library.",
      );
      await onImported();
    } catch (err) {
      setError(extractErrorMessage(err, "Could not import item from Zotero."));
    } finally {
      setImportingKeys((prev) => ({ ...prev, [item.zoteroKey]: false }));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Search Zotero</DialogTitle>
          <DialogDescription>
            Search your remote Zotero library and selectively import items. Exact Zotero key and DOI matches are detected automatically.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {!zoteroConnected ? (
            <div className="rounded-md border border-border-hairline bg-bg-canvas p-4 text-[12px]">
              <p className="font-medium text-text-primary">Zotero is not connected.</p>
              <p className="mt-1 text-text-muted">
                Connect your Zotero API key in Settings to search and import remote items.
              </p>
              <Button asChild variant="primary" size="sm" className="mt-3">
                <Link href="/settings#zotero" onClick={() => onOpenChange(false)}>
                  Open Zotero Settings
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <form onSubmit={(event) => void handleSearch(event)} className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
                  />
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search title, author, or DOI in Zotero…"
                    className="pl-8"
                    disabled={searching}
                  />
                </div>
                {collections.length > 0 && (
                  <select
                    aria-label="Filter Zotero collection"
                    value={collectionKey}
                    onChange={(event) => setCollectionKey(event.target.value)}
                    disabled={searching}
                    className="h-8 rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[12px] text-text-primary sm:w-44"
                  >
                    <option value="">All collections</option>
                    {collections.map((collection) => (
                      <option key={collection.key} value={collection.key}>
                        {collection.name}
                      </option>
                    ))}
                  </select>
                )}
                <Button type="submit" variant="primary" size="md" disabled={searching}>
                  {searching ? "Searching…" : "Search"}
                </Button>
              </form>

              {error && (
                <p
                  role="alert"
                  className="rounded-md border border-status-danger-border bg-status-danger-fill px-3 py-2 text-[12px] text-status-danger-text"
                >
                  {error}
                </p>
              )}

              {hasSearched && results.length === 0 && !searching && (
                <div className="rounded-md border border-border-hairline bg-bg-canvas px-4 py-6 text-center text-[12px] text-text-muted">
                  No bibliographic items found in Zotero for “{query.trim()}”.
                </div>
              )}

              {results.length > 0 && (
                <ul className="divide-y divide-border-hairline rounded-md border border-border-hairline">
                  {results.map((item) => {
                    const importing = Boolean(importingKeys[item.zoteroKey]);
                    const importedStatus = importedKeys[item.zoteroKey];
                    return (
                      <li
                        key={item.zoteroKey}
                        className="flex flex-col justify-between gap-2.5 bg-bg-surface px-3.5 py-3 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-[13px] font-medium text-text-primary">{item.title}</p>
                            {item.matchType === "zotero_key" && (
                              <StatusPill variant="done">In library (key match)</StatusPill>
                            )}
                            {item.matchType === "doi" && (
                              <StatusPill variant="pending">Matches local DOI</StatusPill>
                            )}
                          </div>
                          <p className="text-[12px] text-text-muted">
                            {formatAuthors(item.authors)}
                            {item.year ? ` · ${item.year}` : ""}
                            {item.venue ? ` · ${item.venue}` : ""}
                          </p>
                          <p className="font-mono text-[11px] text-text-muted">
                            Key: {item.zoteroKey}
                            {item.doi ? ` · DOI: ${item.doi}` : ""}
                          </p>
                        </div>

                        <div className="shrink-0">
                          {importedStatus ? (
                            <StatusPill variant="done">
                              <Check size={12} strokeWidth={1.75} aria-hidden="true" />
                              {importedStatus === "added"
                                ? "Imported"
                                : importedStatus === "updated"
                                  ? "Updated"
                                  : "Synced"}
                            </StatusPill>
                          ) : (
                            <Button
                              variant={item.existingReferenceId ? "secondary" : "primary"}
                              size="sm"
                              disabled={importing}
                              onClick={() => void handleImport(item)}
                            >
                              <Download size={13} strokeWidth={1.75} aria-hidden="true" />
                              {importing
                                ? "Importing…"
                                : item.matchType === "doi"
                                  ? "Link & Sync"
                                  : item.matchType === "zotero_key"
                                    ? "Refresh"
                                    : "Import"}
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
