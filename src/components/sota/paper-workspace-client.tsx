"use client";

import { ArrowUpRight, BookMarked, Pencil } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useAppShell } from "@/components/app-shell/shell-context";
import {
  extractErrorMessage,
  PAPER_STATUS_LABELS,
  PAPER_STATUS_VARIANTS,
  PAPER_TYPE_LABELS,
  type PaperStatus,
  type PaperType,
} from "@/components/papers/paper-constants";
import { ReferencesTab } from "@/components/sota/references-tab";
import {
  formatCitation,
  type DrawerFocusTarget,
  type PaperDetail,
  type PaperRefItem,
} from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { StatusPill } from "@/components/ui/status-pill";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatOpenProviderLabel, toSafeExternalUrl } from "@/lib/provider-label";
import type { ProposedRow, SotaColumn, SotaFields } from "@/lib/sota/columns";
import { api } from "@/trpc/client";

const PaperFormModal = dynamic(
  () => import("@/components/papers/paper-form-modal").then((m) => m.PaperFormModal),
  { ssr: false },
);
const AddManualReferenceModal = dynamic(
  () => import("@/components/sota/add-manual-reference-modal").then((m) => m.AddManualReferenceModal),
  { ssr: false },
);
const CustomizeColumnsDialog = dynamic(
  () => import("@/components/sota/customize-columns-dialog").then((m) => m.CustomizeColumnsDialog),
  { ssr: false },
);
const PaperSyncZoteroDialog = dynamic(
  () => import("@/components/sota/paper-sync-zotero-dialog").then((m) => m.PaperSyncZoteroDialog),
  { ssr: false },
);
const PickFromLibraryModal = dynamic(
  () => import("@/components/sota/pick-from-library-modal").then((m) => m.PickFromLibraryModal),
  { ssr: false },
);
const ReferenceDetailDrawer = dynamic(
  () => import("@/components/sota/reference-detail-drawer").then((m) => m.ReferenceDetailDrawer),
  { ssr: false },
);
const SotaTableTab = dynamic(
  () => import("@/components/sota/sota-table-tab").then((m) => m.SotaTableTab),
);

type PaperTab = "references" | "sota";

export type PaperWorkspaceClientProps = {
  initialPaper: PaperDetail;
  initialReferences: PaperRefItem[];
  zoteroConnected: boolean;
};

export function PaperWorkspaceClient({
  initialPaper,
  initialReferences,
  zoteroConnected,
}: PaperWorkspaceClientProps) {
  const { setBreadcrumbs, setContextTarget } = useAppShell();
  const [paper, setPaper] = useState<PaperDetail>(initialPaper);
  const [references, setReferences] = useState<PaperRefItem[]>(initialReferences);
  const [prevProps, setPrevProps] = useState({
    paper: initialPaper,
    references: initialReferences,
  });
  if (prevProps.paper !== initialPaper || prevProps.references !== initialReferences) {
    setPrevProps({ paper: initialPaper, references: initialReferences });
    setPaper(initialPaper);
    setReferences(initialReferences);
  }

  const [activeTab, setActiveTab] = useState<PaperTab>("references");
  const [drawerPaperRefId, setDrawerPaperRefId] = useState<string | null>(null);
  const [drawerFocus, setDrawerFocus] = useState<DrawerFocusTarget>(null);

  const [editPaperOpen, setEditPaperOpen] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const [addManualOpen, setAddManualOpen] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<PaperRefItem | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  useEffect(() => {
    setBreadcrumbs([
      { label: "Researches", href: "/dashboard" },
      { label: paper.research.slug, href: `/research/${paper.research.slug}` },
      { label: paper.title },
    ]);
    setContextTarget({ researchId: paper.researchId, slug: paper.research.slug });
    return () => {
      setBreadcrumbs(null);
      setContextTarget(null);
    };
  }, [
    paper.researchId,
    paper.research.slug,
    paper.title,
    setBreadcrumbs,
    setContextTarget,
  ]);

  const reloadPaperAndRefs = useCallback(async () => {
    const [nextPaper, nextRefs] = await Promise.all([
      api.paper.get.query({ id: paper.id }),
      api.reference.listForPaper.query({ paperId: paper.id }),
    ]);
    setPaper(nextPaper);
    setReferences(nextRefs);
  }, [paper.id]);

  const sotaRows = useMemo(
    () =>
      references
        .filter((item) => item.inSotaTable)
        .sort((a, b) => a.sotaOrder - b.sotaOrder),
    [references],
  );

  const activeDrawerRef = useMemo(
    () => references.find((item) => item.id === drawerPaperRefId) ?? null,
    [references, drawerPaperRefId],
  );

  const linkedReferenceIds = useMemo(
    () => references.map((item) => item.reference.id),
    [references],
  );

  const handlePaperRefUpdated = useCallback((updated: PaperRefItem) => {
    setReferences((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  }, []);

  const handleRowSotaPatched = useCallback(
    (paperRefId: string, sotaFields: SotaFields, updatedAt: Date) => {
      setReferences((prev) =>
        prev.map((item) =>
          item.id === paperRefId ? { ...item, sotaFields, updatedAt } : item,
        ),
      );
    },
    [],
  );

  const handleProposedRowPatched = useCallback(
    (proposedRow: ProposedRow | null, updatedAt: Date) => {
      setPaper((prev) => ({ ...prev, proposedRow, updatedAt }));
    },
    [],
  );

  const handleColumnsUpdated = useCallback((columns: SotaColumn[], updatedAt: Date) => {
    setPaper((prev) => ({ ...prev, sotaColumns: columns, updatedAt }));
  }, []);

  const handleOpenDrawer = useCallback(
    (paperRefId: string, focus: DrawerFocusTarget = null) => {
      setDrawerPaperRefId(paperRefId);
      setDrawerFocus(focus);
    },
    [],
  );

  async function handleConfirmUnlink() {
    if (!unlinkTarget || unlinking) return;
    setUnlinking(true);
    try {
      await api.reference.unlink.mutate({ id: unlinkTarget.id });
      if (drawerPaperRefId === unlinkTarget.id) {
        setDrawerPaperRefId(null);
      }
      await reloadPaperAndRefs();
      toast.success("Unlinked reference from this paper");
      setUnlinkTarget(null);
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not unlink reference."));
    } finally {
      setUnlinking(false);
    }
  }

  const safeDocUrl = toSafeExternalUrl(paper.docUrl);
  const openDocLabel = formatOpenProviderLabel(paper.docUrl);
  const paperTypeLabel = PAPER_TYPE_LABELS[paper.type as PaperType] ?? paper.type;
  const paperStatusLabel = PAPER_STATUS_LABELS[paper.status as PaperStatus] ?? paper.status;
  const paperStatusVariant = PAPER_STATUS_VARIANTS[paper.status as PaperStatus] ?? "neutral";

  return (
    <div className="flex flex-1 flex-col bg-bg-workplane">
      <header className="flex flex-col gap-3 border-b border-border-rule px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill variant="neutral">{paperTypeLabel}</StatusPill>
            <StatusPill variant={paperStatusVariant}>{paperStatusLabel}</StatusPill>
            <span className="inline-flex items-center gap-1.5 rounded-[3px] border border-border-rule bg-bg-workplane-subtle px-2 py-0.5 text-[12px] text-text-muted">
              <BookMarked size={12} strokeWidth={1.75} aria-hidden="true" />
              <span>
                {paper.zoteroCollectionSource === "override"
                  ? `Override: ${paper.effectiveZoteroCollectionName ?? paper.effectiveZoteroCollectionKey}`
                  : paper.zoteroCollectionSource === "inherited"
                    ? `Inherited: ${paper.effectiveZoteroCollectionName ?? paper.effectiveZoteroCollectionKey}`
                    : "No Zotero collection"}
              </span>
            </span>
          </div>

          <h1 className="text-[22px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
            {paper.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {safeDocUrl && (
            <Button variant="secondary" size="md" asChild>
              <a href={safeDocUrl} target="_blank" rel="noopener noreferrer">
                <span>{openDocLabel}</span>
                <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </Button>
          )}

          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => setEditPaperOpen(true)}
          >
            <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Edit Paper</span>
          </Button>
        </div>
      </header>

      <Tabs
        value={activeTab}
        onValueChange={(next) => setActiveTab(next === "sota" ? "sota" : "references")}
        className="flex flex-1 flex-col"
      >
        <TabsList className="px-4 sm:px-6">
          <TabsTrigger value="references">
            <span>References</span>
            <span className="text-[12px] tabular-nums text-text-muted">
              ({references.length})
            </span>
          </TabsTrigger>
          <TabsTrigger value="sota">
            <span>SOTA Table</span>
            <span className="text-[12px] tabular-nums text-text-muted">
              ({sotaRows.length})
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="references" className="flex-1">
          <ReferencesTab
            references={references}
            drawerPaperRefId={drawerPaperRefId}
            onPaperRefUpdated={handlePaperRefUpdated}
            onOpenDrawer={handleOpenDrawer}
            onRequestUnlink={setUnlinkTarget}
            onOpenSyncZotero={() => setSyncOpen(true)}
            onOpenPickLibrary={() => setPickOpen(true)}
            onOpenAddManual={() => setAddManualOpen(true)}
          />
        </TabsContent>

        <TabsContent value="sota" className="flex-1">
          <SotaTableTab
            paper={paper}
            sotaRows={sotaRows}
            drawerPaperRefId={drawerPaperRefId}
            onOpenDrawer={(paperRefId) => handleOpenDrawer(paperRefId, null)}
            onOpenCustomizeColumns={() => setColumnsOpen(true)}
            onSwitchToReferences={() => setActiveTab("references")}
            onRowSotaPatched={handleRowSotaPatched}
            onProposedRowPatched={handleProposedRowPatched}
            onReordered={reloadPaperAndRefs}
          />
        </TabsContent>
      </Tabs>

      {activeDrawerRef && (
        <ReferenceDetailDrawer
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setDrawerPaperRefId(null);
              setDrawerFocus(null);
            }
          }}
          paperRef={activeDrawerRef}
          sotaColumns={paper.sotaColumns}
          focusTarget={drawerFocus}
          onPaperRefUpdated={handlePaperRefUpdated}
          onRowSotaPatched={handleRowSotaPatched}
          onRequestUnlink={setUnlinkTarget}
        />
      )}

      {columnsOpen && (
        <CustomizeColumnsDialog
          open={columnsOpen}
          onOpenChange={setColumnsOpen}
          paperId={paper.id}
          columns={paper.sotaColumns}
          onColumnsUpdated={handleColumnsUpdated}
        />
      )}

      {editPaperOpen && (
        <PaperFormModal
          open={editPaperOpen}
          onOpenChange={setEditPaperOpen}
          researchId={paper.researchId}
          defaultZoteroCollectionName={paper.research.zoteroCollectionName}
          paper={{
            id: paper.id,
            title: paper.title,
            type: paper.type as PaperType,
            status: paper.status as PaperStatus,
            docUrl: paper.docUrl,
            zoteroCollectionKey: paper.zoteroCollectionKey,
            zoteroCollectionName: paper.zoteroCollectionName,
          }}
          onSaved={reloadPaperAndRefs}
        />
      )}

      {syncOpen && (
        <PaperSyncZoteroDialog
          open={syncOpen}
          onOpenChange={setSyncOpen}
          paperId={paper.id}
          defaultCollectionKey={paper.effectiveZoteroCollectionKey}
          defaultCollectionName={paper.effectiveZoteroCollectionName}
          zoteroConnected={zoteroConnected}
          onSynced={reloadPaperAndRefs}
        />
      )}

      {pickOpen && (
        <PickFromLibraryModal
          open={pickOpen}
          onOpenChange={setPickOpen}
          paperId={paper.id}
          linkedReferenceIds={linkedReferenceIds}
          onLinked={reloadPaperAndRefs}
        />
      )}

      {addManualOpen && (
        <AddManualReferenceModal
          open={addManualOpen}
          onOpenChange={setAddManualOpen}
          paperId={paper.id}
          onAdded={reloadPaperAndRefs}
        />
      )}

      <ConfirmModal
        open={Boolean(unlinkTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setUnlinkTarget(null);
        }}
        title="Unlink reference from paper"
        description={
          unlinkTarget
            ? `Unlink "${formatCitation(unlinkTarget.reference.authors, unlinkTarget.reference.year, unlinkTarget.reference.title)}" from this paper? The underlying reference in your Reference Library (/library) and Zotero stays completely intact.`
            : ""
        }
        confirmLabel="Unlink"
        variant="danger"
        loading={unlinking}
        onConfirm={handleConfirmUnlink}
      />
    </div>
  );
}
