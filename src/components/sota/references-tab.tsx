"use client";

import {
  AppWindow,
  BookOpen,
  ExternalLink,
  Library,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
  Unlink,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage, SELECT_FIELD_CLASS } from "@/components/papers/paper-constants";
import {
  formatAuthorsList,
  formatCitation,
  nextReadStatus,
  nextVerificationStatus,
  READ_STATUS_LABELS,
  READ_STATUS_VARIANTS,
  READ_STATUSES,
  VERIFICATION_LABELS,
  VERIFICATION_STATUSES,
  VERIFICATION_VARIANTS,
  type DrawerFocusTarget,
  type PaperRefItem,
  type ReadStatus,
  type SotaFilter,
  type VerificationStatus,
} from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { StatusPill } from "@/components/ui/status-pill";
import { buildZoteroDesktopUrl, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

export type ReferencesTabProps = {
  references: PaperRefItem[];
  drawerPaperRefId: string | null;
  onPaperRefUpdated: (updated: PaperRefItem) => void;
  onOpenDrawer: (paperRefId: string, focus: DrawerFocusTarget) => void;
  onRequestUnlink: (paperRef: PaperRefItem) => void;
  onOpenSyncZotero: () => void;
  onOpenPickLibrary: () => void;
  onOpenAddManual: () => void;
};

export function ReferencesTab({
  references,
  drawerPaperRefId,
  onPaperRefUpdated,
  onOpenDrawer,
  onRequestUnlink,
  onOpenSyncZotero,
  onOpenPickLibrary,
  onOpenAddManual,
}: ReferencesTabProps) {
  const [search, setSearch] = useState("");
  const [sotaFilter, setSotaFilter] = useState<SotaFilter>("all");
  const [readFilter, setReadFilter] = useState<ReadStatus | "all">("all");
  const [verificationFilter, setVerificationFilter] = useState<VerificationStatus | "all">("all");
  const [citedSectionFilter, setCitedSectionFilter] = useState<string>("all");
  const [mutatingIds, setMutatingIds] = useState<Record<string, boolean>>({});

  const availableSections = useMemo(() => {
    const set = new Set<string>();
    for (const item of references) {
      for (const section of item.citedInSections) {
        set.add(section);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [references]);

  const filteredReferences = useMemo(() => {
    const query = search.trim().toLowerCase();
    return references.filter((item) => {
      if (sotaFilter === "in_sota" && !item.inSotaTable) return false;
      if (sotaFilter === "not_in_sota" && item.inSotaTable) return false;
      if (readFilter !== "all" && item.readStatus !== readFilter) return false;
      if (verificationFilter !== "all" && item.verificationStatus !== verificationFilter) {
        return false;
      }
      if (
        citedSectionFilter !== "all" &&
        !item.citedInSections.includes(citedSectionFilter)
      ) {
        return false;
      }
      if (query.length > 0) {
        const authorText = item.reference.authors
          .map((a) => `${a.firstName ?? ""} ${a.lastName}`.trim())
          .join(" ")
          .toLowerCase();
        const haystack = [
          item.reference.title,
          item.reference.venue ?? "",
          item.reference.doi ?? "",
          item.reference.tags.join(" "),
          authorText,
          item.relevanceNotes,
          item.citedInSections.join(" "),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [citedSectionFilter, readFilter, references, search, sotaFilter, verificationFilter]);

  const hasFilters =
    search.trim().length > 0 ||
    sotaFilter !== "all" ||
    readFilter !== "all" ||
    verificationFilter !== "all" ||
    citedSectionFilter !== "all";

  function clearFilters() {
    setSearch("");
    setSotaFilter("all");
    setReadFilter("all");
    setVerificationFilter("all");
    setCitedSectionFilter("all");
  }

  async function quickUpdate(
    item: PaperRefItem,
    patch: {
      inSotaTable?: boolean;
      readStatus?: ReadStatus;
      verificationStatus?: VerificationStatus;
    },
  ) {
    setMutatingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const updated = await api.reference.updatePaperRef.mutate({
        id: item.id,
        ...patch,
      });
      onPaperRefUpdated({
        ...item,
        ...updated,
      });
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not update reference."));
    } finally {
      setMutatingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  return (
    <section className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
            />
            <Input
              aria-label="Search paper references"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, author, DOI…"
              className="pl-8"
            />
          </div>

          <div
            role="group"
            aria-label="Filter by SOTA membership"
            className="inline-flex items-center gap-0.5 rounded-md border border-border-hairline bg-bg-canvas p-0.5"
          >
            {(
              [
                { value: "all", label: "All" },
                { value: "in_sota", label: "In SOTA" },
                { value: "not_in_sota", label: "Not in SOTA" },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={sotaFilter === option.value}
                onClick={() => setSotaFilter(option.value)}
                className={cn(
                  "rounded px-2 py-1 text-[11px] font-medium transition-colors duration-150",
                  sotaFilter === option.value
                    ? "bg-accent-primary text-accent-on-primary"
                    : "text-text-muted hover:text-text-primary",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by read status"
            value={readFilter}
            onChange={(event) => setReadFilter(event.target.value as ReadStatus | "all")}
            className={SELECT_FIELD_CLASS}
          >
            <option value="all">All read states</option>
            {READ_STATUSES.map((status) => (
              <option key={status} value={status}>
                {READ_STATUS_LABELS[status]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by verification status"
            value={verificationFilter}
            onChange={(event) =>
              setVerificationFilter(event.target.value as VerificationStatus | "all")
            }
            className={SELECT_FIELD_CLASS}
          >
            <option value="all">All verification</option>
            {VERIFICATION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {VERIFICATION_LABELS[status]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by cited section"
            value={citedSectionFilter}
            onChange={(event) => setCitedSectionFilter(event.target.value)}
            className={SELECT_FIELD_CLASS}
          >
            <option value="all">All sections</option>
            {availableSections.map((section) => (
              <option key={section} value={section}>
                {section}
              </option>
            ))}
          </select>

          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onOpenSyncZotero}>
            <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Sync Zotero</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={onOpenPickLibrary}>
            <Library size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Pick from Library</span>
          </Button>
          <Button variant="primary" size="sm" onClick={onOpenAddManual}>
            <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Add Manual</span>
          </Button>
        </div>
      </div>

      {/* Table or Empty State */}
      {references.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={16} strokeWidth={1.75} />}
          eyebrow="References"
          title="No references linked to this paper yet"
          description="Sync from Zotero, pick shared references from your Library, or add a manual citation to start screening studies."
          action={
            <>
              <Button variant="primary" size="sm" onClick={onOpenSyncZotero}>
                <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Sync Zotero</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={onOpenPickLibrary}>
                <Library size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Pick from Library</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={onOpenAddManual}>
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Add Manual</span>
              </Button>
            </>
          }
        />
      ) : filteredReferences.length === 0 ? (
        <EmptyState
          icon={<Search size={16} strokeWidth={1.75} />}
          title="No matching references"
          description="Adjust your search query or status filters to see linked references."
          action={
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border-hairline bg-bg-surface">
          <table className="w-full min-w-[920px] border-collapse text-left">
            <thead>
              <tr className="border-b border-border-hairline bg-bg-surface">
                <th scope="col" className="w-16 px-3 py-2.5 text-center">
                  <span className="eyebrow text-text-muted">SOTA</span>
                </th>
                <th scope="col" className="min-w-[260px] px-3 py-2.5">
                  <span className="eyebrow text-text-muted">Reference</span>
                </th>
                <th scope="col" className="w-28 px-3 py-2.5">
                  <span className="eyebrow text-text-muted">Read</span>
                </th>
                <th scope="col" className="w-28 px-3 py-2.5">
                  <span className="eyebrow text-text-muted">Verify</span>
                </th>
                <th scope="col" className="w-40 px-3 py-2.5">
                  <span className="eyebrow text-text-muted">Cited In</span>
                </th>
                <th scope="col" className="min-w-[200px] px-3 py-2.5">
                  <span className="eyebrow text-text-muted">Relevance Notes</span>
                </th>
                <th scope="col" className="w-52 px-3 py-2.5 text-right">
                  <span className="eyebrow text-text-muted">Links &amp; Actions</span>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border-hairline">
              {filteredReferences.map((item) => {
                const busy = Boolean(mutatingIds[item.id]);
                const isActiveDrawer = drawerPaperRefId === item.id;
                const citation = formatCitation(
                  item.reference.authors,
                  item.reference.year,
                  item.reference.title,
                );
                const safeZoteroWebUrl = toSafeExternalUrl(item.reference.zoteroUrl);
                const safeZoteroDesktopUrl = buildZoteroDesktopUrl(item.reference.zoteroKey);

                return (
                  <tr
                    key={item.id}
                    className={cn(
                      "transition-colors duration-150",
                      isActiveDrawer ? "bg-accent-wash/50" : "hover:bg-bg-canvas/40",
                    )}
                  >
                    {/* In SOTA checkbox */}
                    <td className="px-3 py-2.5 text-center align-top">
                      <input
                        type="checkbox"
                        aria-label={`Include ${citation} in SOTA table`}
                        checked={item.inSotaTable}
                        disabled={busy}
                        onChange={(event) =>
                          void quickUpdate(item, { inSotaTable: event.target.checked })
                        }
                        className="mt-1 size-4 cursor-pointer accent-accent-primary disabled:opacity-50"
                      />
                    </td>

                    {/* Study title & bibliographic info */}
                    <td className="px-3 py-2.5 align-top">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px]/[1.35] font-semibold text-text-primary">
                            {item.reference.title}
                          </span>
                          {item.reference.zoteroDeleted && (
                            <StatusPill variant="danger">Trashed in Zotero</StatusPill>
                          )}
                          {item.reference.locallyModifiedAt && (
                            <StatusPill variant="pending">Modified locally</StatusPill>
                          )}
                        </div>
                        <p className="text-[12px]/[1.35] text-text-muted">
                          <span>{formatAuthorsList(item.reference.authors)}</span>
                          {item.reference.year && (
                            <span className="font-mono"> · {item.reference.year}</span>
                          )}
                          {item.reference.venue && <span> · {item.reference.venue}</span>}
                        </p>
                      </div>
                    </td>

                    {/* Inline Read Status pill */}
                    <td className="px-3 py-2.5 align-top">
                      <button
                        type="button"
                        disabled={busy}
                        title="Click to cycle read status"
                        aria-label={`Read status for ${citation}: ${READ_STATUS_LABELS[item.readStatus]}. Click to change.`}
                        onClick={() =>
                          void quickUpdate(item, { readStatus: nextReadStatus(item.readStatus) })
                        }
                        className="rounded-[12px] transition-opacity duration-150 hover:opacity-85 disabled:opacity-50"
                      >
                        <StatusPill variant={READ_STATUS_VARIANTS[item.readStatus]}>
                          {READ_STATUS_LABELS[item.readStatus]}
                        </StatusPill>
                      </button>
                    </td>

                    {/* Inline Verification pill */}
                    <td className="px-3 py-2.5 align-top">
                      <button
                        type="button"
                        disabled={busy}
                        title="Click to toggle verification status"
                        aria-label={`Verification for ${citation}: ${VERIFICATION_LABELS[item.verificationStatus]}. Click to toggle.`}
                        onClick={() =>
                          void quickUpdate(item, {
                            verificationStatus: nextVerificationStatus(item.verificationStatus),
                          })
                        }
                        className="rounded-[12px] transition-opacity duration-150 hover:opacity-85 disabled:opacity-50"
                      >
                        <StatusPill variant={VERIFICATION_VARIANTS[item.verificationStatus]}>
                          {VERIFICATION_LABELS[item.verificationStatus]}
                        </StatusPill>
                      </button>
                    </td>

                    {/* Read-only Cited In preview opening Drawer focused on cited */}
                    <td className="px-3 py-2.5 align-top">
                      <button
                        type="button"
                        aria-label={`Edit cited sections for ${citation}`}
                        onClick={() => onOpenDrawer(item.id, "cited")}
                        className="block w-full rounded px-1 py-0.5 text-left transition-colors duration-150 hover:bg-bg-canvas"
                      >
                        {item.citedInSections.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {item.citedInSections.map((section) => (
                              <span
                                key={section}
                                className="inline-block rounded-[10px] border border-border-hairline bg-bg-canvas px-1.5 py-0.5 text-[10px]/[1.2] text-text-primary"
                              >
                                {section}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-text-muted/75">+ Add section</span>
                        )}
                      </button>
                    </td>

                    {/* Read-only Relevance Notes preview opening Drawer focused on relevance */}
                    <td className="px-3 py-2.5 align-top">
                      <button
                        type="button"
                        aria-label={`Edit relevance notes for ${citation}`}
                        onClick={() => onOpenDrawer(item.id, "relevance")}
                        className="block w-full rounded px-1 py-0.5 text-left transition-colors duration-150 hover:bg-bg-canvas"
                      >
                        {item.relevanceNotes.trim().length > 0 ? (
                          <span className="line-clamp-2 text-[12px]/[1.4] text-text-primary">
                            {item.relevanceNotes}
                          </span>
                        ) : (
                          <span className="text-[11px] text-text-muted/75">Add note…</span>
                        )}
                      </button>
                    </td>

                    {/* Links & Actions */}
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {safeZoteroWebUrl && (
                          <a
                            href={safeZoteroWebUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Open in Zotero Web"
                            className="inline-flex h-7 items-center gap-1 rounded border border-border-hairline bg-bg-canvas px-2 text-[11px] font-medium text-text-muted transition-colors duration-150 hover:text-accent-primary"
                          >
                            <span>Web</span>
                            <ExternalLink size={11} strokeWidth={1.75} aria-hidden="true" />
                          </a>
                        )}

                        {safeZoteroDesktopUrl && (
                          <a
                            href={safeZoteroDesktopUrl}
                            title="Open in Zotero Desktop"
                            className="inline-flex h-7 items-center gap-1 rounded border border-border-hairline bg-bg-canvas px-2 text-[11px] font-medium text-text-muted transition-colors duration-150 hover:text-accent-primary"
                          >
                            <AppWindow size={11} strokeWidth={1.75} aria-hidden="true" />
                            <span>Desktop</span>
                          </a>
                        )}

                        {item.reference.localPdfPath && (
                          <CopyButton
                            value={item.reference.localPdfPath}
                            label="PDF"
                            copiedLabel="Copied"
                            toastMessage="Local PDF path copied."
                            className="h-7 px-2 text-[11px]"
                          />
                        )}

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => onOpenDrawer(item.id, "meta")}
                        >
                          <PanelRightOpen size={13} strokeWidth={1.75} aria-hidden="true" />
                          <span>Details</span>
                        </Button>

                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 enabled:hover:text-status-danger-text"
                          aria-label={`Unlink ${citation} from paper`}
                          title="Unlink from paper"
                          onClick={() => onRequestUnlink(item)}
                        >
                          <Unlink size={13} strokeWidth={1.75} aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
