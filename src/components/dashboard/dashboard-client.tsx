"use client";

import { FolderKanban, Plus, Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAppShell } from "@/components/app-shell/shell-context";
import {
  NoPrimaryFocusCallout,
  PrimaryFocusCard,
  type DashboardResearchItem,
} from "@/components/dashboard/primary-focus-card";
import { ResearchCard, ResearchLedgerRow } from "@/components/dashboard/research-card";
import { SetupChecklist } from "@/components/dashboard/setup-checklist";
import { extractErrorMessage, type ResearchStatus } from "@/components/research/format-helpers";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/trpc/client";

export type StatusFilter = ResearchStatus | "all";

export type DashboardOverview = {
  onboardingDismissed: boolean;
  researchCount: number;
  zoteroConnected: boolean;
  activeTokenCount: number;
  anyTokenUsed: boolean;
};

export type DashboardStatusCounts = Record<StatusFilter, number>;

export type DashboardClientProps = {
  initialResearches: DashboardResearchItem[];
  initialStatusCounts: DashboardStatusCounts;
  initialOverview: DashboardOverview;
  initialStatusFilter: StatusFilter;
};

const STATUS_TABS: readonly { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "deferred", label: "Deferred" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All" },
];

function isValidStatusFilter(value: string | null): value is StatusFilter {
  return (
    value === "active" ||
    value === "deferred" ||
    value === "completed" ||
    value === "archived" ||
    value === "all"
  );
}

export function DashboardClient({
  initialResearches,
  initialStatusCounts,
  initialOverview,
  initialStatusFilter,
}: DashboardClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    openCreateResearchModal,
    refreshResearches,
    researchesVersion,
    copyAgentContext,
    copyingContext,
  } = useAppShell();

  const [researches, setResearches] = useState<DashboardResearchItem[]>(initialResearches);
  const [statusCounts, setStatusCounts] = useState<DashboardStatusCounts>(initialStatusCounts);
  const [overview, setOverview] = useState<DashboardOverview>(initialOverview);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialStatusFilter);
  const [searchQuery, setSearchQuery] = useState("");
  const [reloading, setReloading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DashboardResearchItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const urlStatus = searchParams.get("status");
  const [prevUrlStatus, setPrevUrlStatus] = useState<string | null>(urlStatus);
  if (urlStatus !== prevUrlStatus) {
    setPrevUrlStatus(urlStatus);
    if (isValidStatusFilter(urlStatus)) {
      setStatusFilter(urlStatus);
    } else if (urlStatus === null) {
      setStatusFilter("active");
    }
  }

  const reloadDashboard = useCallback(async () => {
    setReloading(true);
    try {
      const [listResult, overviewResult] = await Promise.all([
        api.research.list.query({ status: "all" }),
        api.security.getOverview.query(),
      ]);
      setResearches(listResult.items);
      setStatusCounts(listResult.statusCounts);
      setOverview({
        onboardingDismissed: overviewResult.onboardingDismissed,
        researchCount: overviewResult.researchCount,
        zoteroConnected: overviewResult.zoteroConnected,
        activeTokenCount: overviewResult.activeTokenCount,
        anyTokenUsed: overviewResult.anyTokenUsed,
      });
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not refresh dashboard."));
    } finally {
      setReloading(false);
    }
  }, []);

  useEffect(() => {
    if (researchesVersion === 0) return;
    let cancelled = false;
    void Promise.all([
      api.research.list.query({ status: "all" }),
      api.security.getOverview.query(),
    ])
      .then(([listResult, overviewResult]) => {
        if (cancelled) return;
        setResearches(listResult.items);
        setStatusCounts(listResult.statusCounts);
        setOverview({
          onboardingDismissed: overviewResult.onboardingDismissed,
          researchCount: overviewResult.researchCount,
          zoteroConnected: overviewResult.zoteroConnected,
          activeTokenCount: overviewResult.activeTokenCount,
          anyTokenUsed: overviewResult.anyTokenUsed,
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(extractErrorMessage(error, "Could not refresh dashboard."));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [researchesVersion]);

  function handleStatusChange(next: string) {
    if (!isValidStatusFilter(next)) return;
    setStatusFilter(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next === "active") {
      params.delete("status");
    } else {
      params.set("status", next);
    }
    const queryString = params.toString();
    router.replace(queryString ? `/dashboard?${queryString}` : "/dashboard", { scroll: false });
  }

  const primaryFocus = useMemo(
    () => researches.find((item) => item.isPrimaryFocus && item.status === "active") ?? null,
    [researches],
  );

  const activeResearches = useMemo(
    () => researches.filter((item) => item.status === "active"),
    [researches],
  );

  const filteredResearches = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return researches.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!query) return true;
      if (
        item.title.toLowerCase().includes(query) ||
        item.slug.toLowerCase().includes(query)
      ) {
        return true;
      }
      return item.keywords.some((keyword) => keyword.toLowerCase().includes(query));
    });
  }, [researches, statusFilter, searchQuery]);

  async function handleTogglePrimaryFocus(target: DashboardResearchItem) {
    setBusyId(target.id);
    try {
      const nextFocus = !target.isPrimaryFocus;
      await api.research.setPrimaryFocus.mutate({
        id: target.id,
        isPrimaryFocus: nextFocus,
      });
      toast.success(
        nextFocus
          ? target.status !== "active"
            ? `Set "${target.title}" as Primary Focus (status set to Active)`
            : `Set "${target.title}" as Primary Focus`
          : `Removed Primary Focus from "${target.title}"`,
      );
      await Promise.all([reloadDashboard(), refreshResearches()]);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update Primary Focus."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.research.delete.mutate({
        id: deleteTarget.id,
        confirmSlug: deleteTarget.slug,
      });
      toast.success(`Deleted "${deleteTarget.title}"`);
      setDeleteTarget(null);
      await Promise.all([reloadDashboard(), refreshResearches()]);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not delete research project."));
    } finally {
      setDeleting(false);
    }
  }

  const hasAnyResearches = statusCounts.all > 0;
  const hasFiltersActive = searchQuery.trim().length > 0 || statusFilter !== "all";

  return (
    <div className="flex flex-1 flex-col bg-bg-workplane">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-rule px-4 py-4 sm:px-6">
        <div>
          <h1 className="text-[22px]/[1.2] font-semibold tracking-[-0.02em] text-text-primary">
            Dashboard
          </h1>
          <p className="mt-0.5 text-[13px] text-text-muted">
            Active studies, linked papers, and workspace status.
          </p>
        </div>
        <Button
          variant="primary"
          size="md"
          onClick={() => openCreateResearchModal({ defaultPrimaryFocus: !hasAnyResearches })}
        >
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>New Research</span>
        </Button>
      </header>

      {primaryFocus ? (
        <PrimaryFocusCard
          research={primaryFocus}
          onCopyAgentContext={(researchId) => copyAgentContext({ researchId })}
          copyingContext={copyingContext}
        />
      ) : activeResearches.length > 0 ? (
        <NoPrimaryFocusCallout
          activeResearches={activeResearches}
          onSetPrimaryFocus={(researchId) => {
            const found = activeResearches.find((item) => item.id === researchId);
            if (found) return handleTogglePrimaryFocus(found);
          }}
          busyId={busyId}
        />
      ) : null}

      {!overview.onboardingDismissed && (
        <SetupChecklist
          researchCount={overview.researchCount}
          zoteroConnected={overview.zoteroConnected}
          activeTokenCount={overview.activeTokenCount}
          anyTokenUsed={overview.anyTokenUsed}
          onDismissed={() => setOverview((prev) => ({ ...prev, onboardingDismissed: true }))}
          onCreateResearch={() =>
            openCreateResearchModal({ defaultPrimaryFocus: !hasAnyResearches })
          }
        />
      )}

      <section aria-label="Research directory" className="flex flex-1 flex-col">
        <div className="flex flex-col gap-3 border-b border-border-rule bg-bg-workplane px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <Tabs value={statusFilter} onValueChange={handleStatusChange}>
            <TabsList variant="segmented">
              {STATUS_TABS.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value}>
                  <span>{tab.label}</span>
                  <span className="text-[11.5px] tabular-nums text-text-muted">
                    {statusCounts[tab.value]}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="relative w-full sm:w-64">
            <Search
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-text-muted"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search by title or keyword"
              aria-label="Search researches by title or keyword"
              className="pr-8 pl-8"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery("")}
                className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-text-muted hover:text-text-primary"
              >
                <X size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {reloading && researches.length === 0 ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : !hasAnyResearches ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<FolderKanban size={18} strokeWidth={1.75} aria-hidden="true" />}
              eyebrow="Private workspace ready"
              title="No research projects yet"
              description="Create your first research project to organize files, manuscripts, SOTA tables, and advising notes."
              action={
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => openCreateResearchModal({ defaultPrimaryFocus: true })}
                >
                  <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>New Research</span>
                </Button>
              }
            />
          </div>
        ) : filteredResearches.length === 0 ? (
          <div className="p-4 sm:p-6">
            <EmptyState
              icon={<Search size={18} strokeWidth={1.75} aria-hidden="true" />}
              title="No matching research projects"
              description={
                searchQuery.trim()
                  ? `No projects match "${searchQuery.trim()}" in the current status filter.`
                  : `No projects have "${statusFilter}" status right now.`
              }
              action={
                hasFiltersActive ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery("");
                      handleStatusChange("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-border-rule bg-bg-workplane-subtle text-[12px] font-medium text-text-muted">
                    <th className="py-2.5 pr-3 pl-4 font-medium sm:pl-6">Research</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Papers</th>
                    <th className="px-3 py-2.5 font-medium">Open actions</th>
                    <th className="px-3 py-2.5 font-medium">Zotero collection</th>
                    <th className="py-2.5 pr-4 pl-3 text-right font-medium sm:pr-6">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredResearches.map((item) => (
                    <ResearchLedgerRow
                      key={item.id}
                      research={item}
                      busy={busyId === item.id}
                      onTogglePrimaryFocus={handleTogglePrimaryFocus}
                      onCopyAgentContext={(researchId) => copyAgentContext({ researchId })}
                      onRequestDelete={setDeleteTarget}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden">
              {filteredResearches.map((item) => (
                <ResearchCard
                  key={item.id}
                  research={item}
                  busy={busyId === item.id}
                  onTogglePrimaryFocus={handleTogglePrimaryFocus}
                  onCopyAgentContext={(researchId) => copyAgentContext({ researchId })}
                  onRequestDelete={setDeleteTarget}
                />
              ))}
            </div>
          </>
        )}
      </section>

      <ConfirmModal
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete research project"
        description="This permanently removes this research project, its papers, advising notes, and action items. Shared references in your Reference Library (/library) will stay intact."
        confirmLabel="Delete Research"
        variant="danger"
        loading={deleting}
        confirmationValue={deleteTarget?.slug}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
