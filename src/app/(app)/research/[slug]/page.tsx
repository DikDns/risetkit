import { ResearchWorkspaceClient } from "@/components/research/research-workspace-client";
import { loadResearchWorkspacePageData } from "@/server/loaders/workspace";

export default async function ResearchWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const {
    research,
    paperSummaries,
    initialPaperItems,
    notes,
    actions,
    actionCounts,
    zoteroConnected,
  } = await loadResearchWorkspacePageData(slug);

  return (
    <ResearchWorkspaceClient
      initialResearch={research}
      initialPapers={paperSummaries}
      initialPaperItems={initialPaperItems}
      initialNotes={notes}
      initialActions={actions}
      initialActionCounts={actionCounts}
      zoteroConnected={zoteroConnected}
    />
  );
}
