"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppShell } from "@/components/app-shell/shell-context";
import type { PaperListItem } from "@/components/papers/papers-tab";
import { ArtifactsPanel } from "@/components/research/artifacts-panel";
import { MetadataPanel } from "@/components/research/metadata-panel";
import { OverviewRightRail } from "@/components/research/overview-right-rail";
import { PapersTabSlot } from "@/components/research/papers-tab-slot";
import { ResearchHeader } from "@/components/research/research-header";
import type {
  AdvisingActionCounts,
  AdvisingActionItem,
  AdvisingNoteItem,
  PaperSummary,
  ResearchDetail,
} from "@/components/research/types";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const AdvisingTab = dynamic(
  () => import("@/components/research/advising-tab").then((m) => m.AdvisingTab),
);

type WorkspaceTab = "overview" | "papers" | "advising";

export type ResearchWorkspaceClientProps = {
  initialResearch: ResearchDetail;
  initialPapers: readonly PaperSummary[];
  initialPaperItems?: readonly PaperListItem[];
  initialNotes: readonly AdvisingNoteItem[];
  initialActions: readonly AdvisingActionItem[];
  initialActionCounts: AdvisingActionCounts;
  zoteroConnected: boolean;
};

export function ResearchWorkspaceClient({
  initialResearch,
  initialPapers,
  initialPaperItems,
  initialNotes,
  initialActions,
  initialActionCounts,
  zoteroConnected,
}: ResearchWorkspaceClientProps) {
  const { setBreadcrumbs, setContextTarget, refreshResearches, copyAgentContext, copyingContext } =
    useAppShell();

  const [research, setResearch] = useState<ResearchDetail>(initialResearch);
  const [prevInitialResearch, setPrevInitialResearch] = useState<ResearchDetail>(initialResearch);
  if (prevInitialResearch !== initialResearch) {
    setPrevInitialResearch(initialResearch);
    setResearch(initialResearch);
  }
  const [paperItems, setPaperItems] = useState<readonly PaperListItem[] | undefined>(
    initialPaperItems,
  );
  const [prevInitialPaperItems, setPrevInitialPaperItems] = useState(initialPaperItems);
  if (prevInitialPaperItems !== initialPaperItems) {
    setPrevInitialPaperItems(initialPaperItems);
    setPaperItems(initialPaperItems);
  }
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [metadataDirty, setMetadataDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<WorkspaceTab | null>(null);

  const paperSummaries = useMemo<readonly PaperSummary[]>(() => {
    if (!paperItems) return initialPapers;
    return paperItems.map((paper) => ({
      id: paper.id,
      title: paper.title,
      type: paper.type,
      status: paper.status,
      docUrl: paper.docUrl,
      refCount: paper.refCount,
      sotaCount: paper.sotaCount,
    }));
  }, [initialPapers, paperItems]);

  const handlePapersChange = useCallback((nextPapers: readonly PaperListItem[] | undefined) => {
    setPaperItems(nextPapers);
    if (nextPapers) {
      setResearch((prev) =>
        prev.paperCount === nextPapers.length ? prev : { ...prev, paperCount: nextPapers.length },
      );
    }
  }, []);

  useEffect(() => {
    setBreadcrumbs([
      { label: "Researches", href: "/dashboard" },
      { label: research.slug },
    ]);
    setContextTarget({ researchId: research.id, slug: research.slug });
    return () => {
      setBreadcrumbs(null);
      setContextTarget(null);
    };
  }, [research.id, research.slug, setBreadcrumbs, setContextTarget]);

  const handleTabRequest = useCallback(
    (next: string) => {
      const targetTab: WorkspaceTab =
        next === "papers" || next === "advising" ? next : "overview";
      if (targetTab === activeTab) return;
      if (activeTab === "overview" && metadataDirty) {
        setPendingTab(targetTab);
        return;
      }
      setActiveTab(targetTab);
    },
    [activeTab, metadataDirty],
  );

  const handleOpenActionCountChange = useCallback((openTotal: number) => {
    setResearch((prev) => ({ ...prev, openActionCount: openTotal }));
  }, []);

  return (
    <div className="flex flex-1 flex-col bg-bg-workplane">
      <ResearchHeader
        research={research}
        onUpdated={setResearch}
        onRefreshSidebar={refreshResearches}
      />

      <Tabs
        value={activeTab}
        onValueChange={handleTabRequest}
        className="flex flex-1 flex-col"
      >
        <TabsList className="px-4 sm:px-6">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="papers">
            <span>Papers</span>
            <span className="text-[12px] tabular-nums text-text-muted">
              ({research.paperCount})
            </span>
          </TabsTrigger>
          <TabsTrigger value="advising">
            <span>Advising</span>
            <span className="text-[12px] tabular-nums text-text-muted">
              ({research.openActionCount} open)
            </span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="flex-1">
          <div className="grid min-h-full grid-cols-1 lg:grid-cols-[minmax(0,68fr)_minmax(280px,32fr)]">
            <div className="min-w-0 divide-y divide-border-rule border-b border-border-rule lg:border-r lg:border-b-0">
              <ArtifactsPanel
                researchId={research.id}
                artifacts={research.artifacts}
                onArtifactsChange={(nextArtifacts) =>
                  setResearch((prev) => ({
                    ...prev,
                    artifacts: nextArtifacts,
                    artifactCount: nextArtifacts.length,
                  }))
                }
              />
              <MetadataPanel
                research={research}
                onSaved={setResearch}
                onRefreshSidebar={refreshResearches}
                onDirtyChange={setMetadataDirty}
              />
            </div>

            <OverviewRightRail
              research={research}
              zoteroConnected={zoteroConnected}
              onUpdated={setResearch}
              onCopyAgentContext={() =>
                copyAgentContext({ researchId: research.id, slug: research.slug })
              }
              copyingContext={copyingContext}
            />
          </div>
        </TabsContent>

        <TabsContent value="papers" className="flex-1">
          <PapersTabSlot
            researchId={research.id}
            researchSlug={research.slug}
            defaultZoteroCollectionName={research.zoteroCollectionName}
            initialPapers={paperItems}
            onPapersChange={handlePapersChange}
          />
        </TabsContent>

        <TabsContent value="advising" className="flex-1">
          <AdvisingTab
            researchId={research.id}
            papers={paperSummaries}
            initialNotes={initialNotes}
            initialActions={initialActions}
            initialCounts={initialActionCounts}
            onOpenActionCountChange={handleOpenActionCountChange}
          />
        </TabsContent>
      </Tabs>

      <ConfirmModal
        open={pendingTab !== null}
        onOpenChange={(open) => {
          if (!open) setPendingTab(null);
        }}
        title="Discard unsaved changes?"
        description="You have unsaved edits to this research project's metadata or abstract. Switching tabs will discard those unsaved changes."
        confirmLabel="Discard changes"
        variant="danger"
        onConfirm={() => {
          if (pendingTab) {
            setMetadataDirty(false);
            setActiveTab(pendingTab);
            setPendingTab(null);
          }
        }}
      />
    </div>
  );
}
